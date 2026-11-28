//! authdiff-guard: hace cumplir on-chain la parte determinista de la política
//! sobre los cambios de configuración de un multisig de Squads v4.
//!
//! El multisig debe ser "controlado" y su `config_authority` debe ser el PDA
//! `["guard", multisig]` de este programa. Así, ningún cambio de umbral o de
//! demora entra sin pasar por aquí, y aquí exigimos dos cosas a la vez:
//! consenso (aprobaciones de miembros votantes hasta el umbral actual) y
//! política (umbral mínimo, rango de demora).
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

declare_id!("CmcE8AwybY3Jxekx1Hp58YEfDnFd4RmnSTdVudx9KykG");

pub const SQUADS_PROGRAM_ID: Pubkey = pubkey!("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
pub const POLICY_SEED: &[u8] = b"policy";
pub const GUARD_SEED: &[u8] = b"guard";
pub const CHANGE_SEED: &[u8] = b"change";
pub const MAX_APPROVALS: usize = 16;

/// Discriminadores de Anchor de las instrucciones de multisig controlado de Squads v4.
const IX_CHANGE_THRESHOLD: [u8; 8] = [0x8d, 0x2a, 0x0f, 0x7e, 0xa9, 0x5c, 0x3e, 0xb5];
const IX_SET_TIME_LOCK: [u8; 8] = [0x94, 0x9a, 0x79, 0x4d, 0xd4, 0xfe, 0x9b, 0x48];

const PERM_VOTE: u8 = 1 << 1;

#[program]
pub mod authdiff_guard {
    use super::*;

    /// Crea la política del multisig. Solo puede hacerlo un miembro votante.
    pub fn init_policy(
        ctx: Context<InitPolicy>,
        min_threshold: u16,
        min_time_lock: u32,
        max_time_lock: u32,
    ) -> Result<()> {
        require!(min_threshold >= 1, GuardError::InvalidPolicy);
        require!(min_time_lock <= max_time_lock, GuardError::InvalidPolicy);
        let ms = SquadsMultisig::parse(&ctx.accounts.multisig)?;
        require!(ms.is_voter(&ctx.accounts.admin.key()), GuardError::NotAVoter);

        let policy = &mut ctx.accounts.policy;
        policy.multisig = ctx.accounts.multisig.key();
        policy.admin = ctx.accounts.admin.key();
        policy.min_threshold = min_threshold;
        policy.min_time_lock = min_time_lock;
        policy.max_time_lock = max_time_lock;
        policy.version = 1;
        policy.bump = ctx.bumps.policy;
        emit!(PolicyInitialized { multisig: policy.multisig, min_threshold, min_time_lock, max_time_lock });
        Ok(())
    }

    /// Propone un cambio. Lo crea un miembro votante; su firma cuenta como primera aprobación.
    pub fn propose_change(ctx: Context<ProposeChange>, index: u64, change: Change) -> Result<()> {
        let ms = SquadsMultisig::parse(&ctx.accounts.multisig)?;
        let proposer = ctx.accounts.proposer.key();
        require!(ms.is_voter(&proposer), GuardError::NotAVoter);

        let pending = &mut ctx.accounts.pending;
        pending.multisig = ctx.accounts.multisig.key();
        pending.index = index;
        pending.proposer = proposer;
        pending.change = change;
        pending.approvals = vec![proposer];
        pending.executed = false;
        pending.bump = ctx.bumps.pending;
        emit!(ChangeProposed { multisig: pending.multisig, index, change });
        Ok(())
    }

    pub fn approve_change(ctx: Context<ApproveChange>) -> Result<()> {
        let ms = SquadsMultisig::parse(&ctx.accounts.multisig)?;
        let member = ctx.accounts.member.key();
        require!(ms.is_voter(&member), GuardError::NotAVoter);
        let pending = &mut ctx.accounts.pending;
        require!(!pending.executed, GuardError::AlreadyExecuted);
        require!(!pending.approvals.contains(&member), GuardError::AlreadyApproved);
        require!(pending.approvals.len() < MAX_APPROVALS, GuardError::TooManyApprovals);
        pending.approvals.push(member);
        Ok(())
    }

    /// Ejecuta el cambio si hay consenso y cumple la política; si no, falla con el motivo.
    pub fn execute_change(ctx: Context<ExecuteChange>) -> Result<()> {
        let ms = SquadsMultisig::parse(&ctx.accounts.multisig)?;
        let guard_key = ctx.accounts.guard_authority.key();
        require_keys_eq!(ms.config_authority, guard_key, GuardError::GuardIsNotConfigAuthority);

        let pending = &ctx.accounts.pending;
        require!(!pending.executed, GuardError::AlreadyExecuted);

        // Consenso: solo cuentan aprobaciones de quienes siguen siendo votantes hoy.
        let valid = pending.approvals.iter().filter(|k| ms.is_voter(k)).count();
        require!(valid >= ms.threshold as usize, GuardError::NotEnoughApprovals);

        // Política, sobre el estado resultante.
        let policy = &ctx.accounts.policy;
        let data = match pending.change {
            Change::ChangeThreshold { new_threshold } => {
                require!(new_threshold >= policy.min_threshold, GuardError::ThresholdBelowPolicy);
                require!((new_threshold as usize) <= ms.voters(), GuardError::ThresholdAboveVoters);
                let mut d = IX_CHANGE_THRESHOLD.to_vec();
                d.extend_from_slice(&new_threshold.to_le_bytes());
                d.push(0); // memo: None
                d
            }
            Change::SetTimeLock { time_lock } => {
                require!(time_lock >= policy.min_time_lock, GuardError::TimeLockBelowPolicy);
                require!(time_lock <= policy.max_time_lock, GuardError::TimeLockAbovePolicy);
                let mut d = IX_SET_TIME_LOCK.to_vec();
                d.extend_from_slice(&time_lock.to_le_bytes());
                d.push(0);
                d
            }
        };

        // CPI a Squads firmando con el PDA guard. rent_payer y system_program
        // son opcionales en Squads: pasar su program id significa "None".
        let ix = Instruction {
            program_id: SQUADS_PROGRAM_ID,
            accounts: vec![
                AccountMeta::new(ctx.accounts.multisig.key(), false),
                AccountMeta::new_readonly(guard_key, true),
                AccountMeta::new_readonly(SQUADS_PROGRAM_ID, false),
                AccountMeta::new_readonly(SQUADS_PROGRAM_ID, false),
            ],
            data,
        };
        let multisig_key = ctx.accounts.multisig.key();
        let seeds: &[&[u8]] = &[GUARD_SEED, multisig_key.as_ref(), &[ctx.bumps.guard_authority]];
        invoke_signed(
            &ix,
            &[
                ctx.accounts.multisig.to_account_info(),
                ctx.accounts.guard_authority.to_account_info(),
                ctx.accounts.squads_program.to_account_info(),
            ],
            &[seeds],
        )?;

        let pending = &mut ctx.accounts.pending;
        pending.executed = true;
        emit!(ChangeExecuted { multisig: multisig_key, index: pending.index, change: pending.change });
        Ok(())
    }
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
pub enum Change {
    ChangeThreshold { new_threshold: u16 },
    SetTimeLock { time_lock: u32 },
}

#[account]
#[derive(InitSpace)]
pub struct Policy {
    pub multisig: Pubkey,
    pub admin: Pubkey,
    pub min_threshold: u16,
    pub min_time_lock: u32,
    pub max_time_lock: u32,
    pub version: u32,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct PendingChange {
    pub multisig: Pubkey,
    pub index: u64,
    pub proposer: Pubkey,
    pub change: Change,
    #[max_len(16)]
    pub approvals: Vec<Pubkey>,
    pub executed: bool,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitPolicy<'info> {
    #[account(
        init,
        payer = admin,
        space = 8 + Policy::INIT_SPACE,
        seeds = [POLICY_SEED, multisig.key().as_ref()],
        bump
    )]
    pub policy: Account<'info, Policy>,
    /// CHECK: cuenta Multisig de Squads; se valida el owner y se decodifica a mano.
    #[account(owner = SQUADS_PROGRAM_ID)]
    pub multisig: UncheckedAccount<'info>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(index: u64)]
pub struct ProposeChange<'info> {
    #[account(
        init,
        payer = proposer,
        space = 8 + PendingChange::INIT_SPACE,
        seeds = [CHANGE_SEED, multisig.key().as_ref(), &index.to_le_bytes()],
        bump
    )]
    pub pending: Account<'info, PendingChange>,
    #[account(seeds = [POLICY_SEED, multisig.key().as_ref()], bump = policy.bump, has_one = multisig)]
    pub policy: Account<'info, Policy>,
    /// CHECK: cuenta Multisig de Squads.
    #[account(owner = SQUADS_PROGRAM_ID)]
    pub multisig: UncheckedAccount<'info>,
    #[account(mut)]
    pub proposer: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ApproveChange<'info> {
    #[account(mut, has_one = multisig)]
    pub pending: Account<'info, PendingChange>,
    /// CHECK: cuenta Multisig de Squads.
    #[account(owner = SQUADS_PROGRAM_ID)]
    pub multisig: UncheckedAccount<'info>,
    pub member: Signer<'info>,
}

#[derive(Accounts)]
pub struct ExecuteChange<'info> {
    #[account(mut, has_one = multisig)]
    pub pending: Account<'info, PendingChange>,
    #[account(seeds = [POLICY_SEED, multisig.key().as_ref()], bump = policy.bump, has_one = multisig)]
    pub policy: Account<'info, Policy>,
    /// CHECK: cuenta Multisig de Squads; Squads la modifica en la CPI.
    #[account(mut, owner = SQUADS_PROGRAM_ID)]
    pub multisig: UncheckedAccount<'info>,
    /// CHECK: PDA sin datos que firma la CPI como config_authority.
    #[account(seeds = [GUARD_SEED, multisig.key().as_ref()], bump)]
    pub guard_authority: UncheckedAccount<'info>,
    /// CHECK: programa de Squads v4.
    #[account(address = SQUADS_PROGRAM_ID)]
    pub squads_program: UncheckedAccount<'info>,
    pub executor: Signer<'info>,
}

/// Vista mínima de la cuenta Multisig de Squads v4 (borsh, tras el discriminador de 8 bytes):
/// create_key, config_authority, threshold u16, time_lock u32, transaction_index u64,
/// stale_transaction_index u64, rent_collector Option<Pubkey>, bump u8, members Vec<Member>.
pub struct SquadsMultisig {
    pub config_authority: Pubkey,
    pub threshold: u16,
    pub time_lock: u32,
    pub members: Vec<(Pubkey, u8)>,
}

impl SquadsMultisig {
    pub fn parse(info: &AccountInfo) -> Result<Self> {
        let data = info.try_borrow_data()?;
        let mut r = Reader { d: &data, i: 8 };
        let _create_key = r.pubkey()?;
        let config_authority = r.pubkey()?;
        let threshold = u16::from_le_bytes(r.take::<2>()?);
        let time_lock = u32::from_le_bytes(r.take::<4>()?);
        r.skip(16)?; // transaction_index, stale_transaction_index
        if r.take::<1>()?[0] == 1 {
            r.skip(32)?; // rent_collector
        }
        r.skip(1)?; // bump
        let n = u32::from_le_bytes(r.take::<4>()?) as usize;
        let mut members = Vec::with_capacity(n);
        for _ in 0..n {
            let key = r.pubkey()?;
            let mask = r.take::<1>()?[0];
            members.push((key, mask));
        }
        Ok(Self { config_authority, threshold, time_lock, members })
    }

    pub fn is_voter(&self, key: &Pubkey) -> bool {
        self.members.iter().any(|(k, m)| k == key && m & PERM_VOTE != 0)
    }

    pub fn voters(&self) -> usize {
        self.members.iter().filter(|(_, m)| m & PERM_VOTE != 0).count()
    }
}

struct Reader<'a> {
    d: &'a [u8],
    i: usize,
}

impl<'a> Reader<'a> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N]> {
        let end = self.i.checked_add(N).ok_or(GuardError::InvalidMultisigAccount)?;
        let s = self.d.get(self.i..end).ok_or(GuardError::InvalidMultisigAccount)?;
        self.i = end;
        let mut out = [0u8; N];
        out.copy_from_slice(s);
        Ok(out)
    }
    fn skip(&mut self, n: usize) -> Result<()> {
        let end = self.i.checked_add(n).ok_or(GuardError::InvalidMultisigAccount)?;
        require!(end <= self.d.len(), GuardError::InvalidMultisigAccount);
        self.i = end;
        Ok(())
    }
    fn pubkey(&mut self) -> Result<Pubkey> {
        Ok(Pubkey::new_from_array(self.take::<32>()?))
    }
}

#[event]
pub struct PolicyInitialized {
    pub multisig: Pubkey,
    pub min_threshold: u16,
    pub min_time_lock: u32,
    pub max_time_lock: u32,
}

#[event]
pub struct ChangeProposed {
    pub multisig: Pubkey,
    pub index: u64,
    pub change: Change,
}

#[event]
pub struct ChangeExecuted {
    pub multisig: Pubkey,
    pub index: u64,
    pub change: Change,
}

#[error_code]
pub enum GuardError {
    #[msg("La política no es válida")]
    InvalidPolicy,
    #[msg("La cuenta no es un multisig de Squads v4 válido")]
    InvalidMultisigAccount,
    #[msg("El firmante no es un miembro votante del multisig")]
    NotAVoter,
    #[msg("El cambio ya fue ejecutado")]
    AlreadyExecuted,
    #[msg("Este miembro ya aprobó el cambio")]
    AlreadyApproved,
    #[msg("Demasiadas aprobaciones")]
    TooManyApprovals,
    #[msg("Faltan aprobaciones para alcanzar el umbral actual")]
    NotEnoughApprovals,
    #[msg("El guard no es la config_authority del multisig")]
    GuardIsNotConfigAuthority,
    #[msg("El nuevo umbral queda por debajo del mínimo de la política")]
    ThresholdBelowPolicy,
    #[msg("El nuevo umbral supera a los miembros votantes")]
    ThresholdAboveVoters,
    #[msg("La demora queda por debajo del mínimo de la política")]
    TimeLockBelowPolicy,
    #[msg("La demora supera el máximo de la política")]
    TimeLockAbovePolicy,
}
