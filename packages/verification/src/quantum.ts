// Exposición cuántica de un multisig. Determinista, sin red.
//
// Una computadora cuántica capaz de romper Ed25519 no existe hoy. Si existe,
// podría firmar por cualquier llave cuya pública conozca, y en Solana la
// dirección de una wallet ES su llave pública. La cuenta es la misma que para
// llaves robadas, así que el resultado también sirve hoy.
//
// Nunca se concluye "seguro": lo que firma un programa no se puede verificar
// desde la dirección.
import type { Address, Locale, MemberSnapshot, MultisigSnapshot, SpendingLimitSnapshot, U64String } from "@authdiff/domain";
import { translator } from "./format.ts";

/** ed25519 = llave normal; program = dirección sin llave privada (PDA); authdiff_guard = el PDA de nuestro guard. */
export type SignerKind = "ed25519" | "program" | "authdiff_guard";

export interface QuantumKey {
  address: Address;
  kind: SignerKind;
  isMember: boolean;
  permissions: string[];
  /** Límites de gasto vigentes que puede usar sin propuesta. */
  limits: number;
  isConfigAuthority: boolean;
}

export interface QuantumIssue {
  code: "guard-blocks" | "config-key" | "config-program" | "limit-members" | "limits-unknown" | "no-spare" | "time-lock";
  severity: "blocks" | "warning" | "info";
  message: string;
}

export interface QuantumAssessment {
  multisig: Address;
  threshold: number;
  keys: QuantumKey[];
  /**
   * Llaves Ed25519 que habría que falsificar (o robar) para lograrlo por cada vía.
   * null = con llaves Ed25519 solas no basta.
   */
  keysNeeded: { proposal: number | null; spendingLimit: number | null; configAuthority: number | null };
  /** El menor de los tres. */
  weakest: number | null;
  level: "exposed" | "undetermined";
  /** Lo que una sola llave puede sacar por periodo, por mint, en unidades mínimas. */
  oneKeyAmounts: Record<Address, U64String>;
  /** Votantes Ed25519 que hay que reemplazar para que dejen de alcanzar el umbral. */
  votersToReplace: number;
  canRotate: "yes" | "no" | "depends";
  issues: QuantumIssue[];
  plan: string[];
}

/** Mínimo de llaves Ed25519 que reúnen umbral de votos, alguien que inicie y alguien que ejecute. */
function minimumForProposal(members: MemberSnapshot[], threshold: number): number | null {
  if (members.filter((m) => m.permissions.vote).length < threshold) return null;
  const initiators = members.filter((m) => m.permissions.initiate);
  const executors = members.filter((m) => m.permissions.execute);
  let best: number | null = null;
  for (const i of initiators) {
    for (const e of executors) {
      const chosen = i === e ? [i] : [i, e];
      const votes = chosen.filter((m) => m.permissions.vote).length;
      const size = chosen.length + Math.max(0, threshold - votes);
      if (best === null || size < best) best = size;
    }
  }
  return best;
}

const usable = (l: SpendingLimitSnapshot) =>
  BigInt(l.period === "one_time" ? (l.remainingAmount ?? l.amount) : l.amount) > 0n;

export function assessQuantum(input: {
  snapshot: MultisigSnapshot;
  kindOf: (address: Address) => SignerKind;
  /** true si no se pudieron leer los límites de gasto. */
  limitsUnknown?: boolean;
  locale?: Locale;
}): QuantumAssessment {
  const { snapshot: s, kindOf, limitsUnknown = false } = input;
  const t = translator(input.locale);
  const limits = s.spendingLimits.filter(usable);
  const authority = s.configAuthority;

  const addresses = [...new Set([
    ...s.members.map((m) => m.address),
    ...limits.flatMap((l) => l.members),
    ...(authority ? [authority] : []),
  ])];
  const keys: QuantumKey[] = addresses.map((address) => {
    const member = s.members.find((m) => m.address === address);
    return {
      address,
      kind: kindOf(address),
      isMember: member !== undefined,
      permissions: member ? Object.entries(member.permissions).filter(([, on]) => on).map(([name]) => name) : [],
      limits: limits.filter((l) => l.members.includes(address)).length,
      isConfigAuthority: address === authority,
    };
  });

  const forgeable = s.members.filter((m) => kindOf(m.address) === "ed25519");
  const oneKey = limits.filter((l) => l.members.some((a) => kindOf(a) === "ed25519"));
  const oneKeyAmounts: Record<Address, U64String> = {};
  for (const l of oneKey) {
    const amount = BigInt(l.period === "one_time" ? (l.remainingAmount ?? l.amount) : l.amount);
    oneKeyAmounts[l.mint] = (BigInt(oneKeyAmounts[l.mint] ?? "0") + amount).toString();
  }

  const keysNeeded = {
    proposal: minimumForProposal(forgeable, s.threshold),
    spendingLimit: oneKey.length > 0 ? 1 : null,
    configAuthority: authority && kindOf(authority) === "ed25519" ? 1 : null,
  };
  const found = Object.values(keysNeeded).filter((n): n is number => n !== null);
  const weakest = found.length > 0 ? Math.min(...found) : null;
  // Un límite que no se pudo leer podría bajar el mínimo a una llave.
  const level = weakest === null || (limitsUnknown && weakest !== 1) ? "undetermined" : "exposed";

  const forgeableVoters = forgeable.filter((m) => m.permissions.vote).length;
  const votersToReplace = Math.max(0, forgeableVoters - s.threshold + 1);
  const voters = s.members.filter((m) => m.permissions.vote).length;
  const authorityKind = authority ? kindOf(authority) : null;
  const canRotate = authorityKind === "authdiff_guard" ? "no" : authorityKind === "program" ? "depends" : "yes";

  const issues: QuantumIssue[] = [];
  const issue = (code: QuantumIssue["code"], severity: QuantumIssue["severity"], message: string) =>
    issues.push({ code, severity, message });
  if (authorityKind === "authdiff_guard") {
    issue("guard-blocks", "blocks", t("La autoridad de configuración es authdiff-guard, que solo cambia el umbral y la demora. No permite rotar firmantes ni cambiar la autoridad.", "The config authority is authdiff-guard, which only changes the threshold and the delay. It cannot rotate signers or change the authority."));
  }
  if (authorityKind === "ed25519") {
    issue("config-key", "warning", t("Una sola llave (la autoridad de configuración) puede cambiar miembros y umbral.", "A single key (the config authority) can change members and threshold."));
  }
  if (authorityKind === "program") {
    issue("config-program", "warning", t("La autoridad de configuración la controla un programa: poder rotar firmantes depende de él.", "The config authority is controlled by a program: rotating signers depends on it."));
  }
  if (oneKey.length > 0) {
    issue("limit-members", "warning", t(`${oneKey.length} límite(s) de gasto se usan con una sola llave. Tienen su propia lista: quitar un miembro del multisig no lo quita del límite.`, `${oneKey.length} spending limit(s) can be used with a single key. They keep their own list: removing a multisig member does not remove them from the limit.`));
  }
  if (limitsUnknown) {
    issue("limits-unknown", "warning", t("No se pudieron leer los límites de gasto; podrían bajar el mínimo a una llave.", "Spending limits could not be read; they could lower the minimum to one key."));
  }
  if (!authority && voters <= s.threshold) {
    issue("no-spare", "warning", t("El umbral exige a todos los votantes: si uno pierde su llave o no puede migrar, no se puede rotar a nadie.", "The threshold requires every voter: if one loses their key or cannot migrate, nobody can be rotated."));
  }
  if (s.timeLockSeconds > 0) {
    issue("time-lock", "info", t("Cada cambio de firmantes tendrá que esperar la demora del multisig.", "Every signer change will have to wait for the multisig delay."));
  }

  const plan: string[] = [];
  if (authorityKind === "authdiff_guard") {
    plan.push(t("Actualice el programa authdiff-guard para que permita rotar firmantes. Sin eso no se puede migrar.", "Upgrade the authdiff-guard program so it allows rotating signers. Without that you cannot migrate."));
  }
  if (authorityKind === "ed25519") {
    plan.push(t("Quite la autoridad de configuración de una sola llave: déjela vacía o en otro multisig.", "Remove the single-key config authority: leave it empty or give it to another multisig."));
  }
  if (oneKey.length > 0) {
    plan.push(t("Elimine o rehaga los límites de gasto que dependen de llaves Ed25519.", "Remove or recreate the spending limits that depend on Ed25519 keys."));
  }
  if (!authority && voters <= s.threshold) {
    plan.push(t("Agregue un firmante de repuesto, para que el umbral no exija a todos.", "Add a spare signer, so the threshold does not require everyone."));
  }
  if (forgeable.length > 0) {
    plan.push(t("Elija un firmante poscuántico y pruébelo en devnet. A diciembre de 2026 no conocemos uno listo para producción en Squads.", "Choose a post-quantum signer and test it on devnet. As of December 2026 we know of none ready for production on Squads."));
    if (votersToReplace > 0) {
      plan.push(t(`Reemplace al menos ${votersToReplace} votante(s): alta del nuevo y baja del anterior en la misma transacción, de uno en uno, comprobando que el nuevo puede votar antes de seguir.`, `Replace at least ${votersToReplace} voter(s): add the new one and remove the old one in the same transaction, one at a time, checking that the new one can vote before continuing.`));
    }
    plan.push(t("Antes de cada cambio, ejecute o cancele las propuestas pendientes (el cambio las invalida) y verifique la transacción en AuthDiff.", "Before each change, execute or cancel pending proposals (the change invalidates them) and check the transaction in AuthDiff."));
  } else {
    plan.push(t("Revise qué programa controla cada firmante y qué llaves hay detrás: desde la dirección no se puede saber.", "Check which program controls each signer and which keys are behind it: the address alone cannot tell you."));
  }

  return {
    multisig: s.address,
    threshold: s.threshold,
    keys,
    keysNeeded,
    weakest,
    level,
    oneKeyAmounts,
    votersToReplace,
    canRotate,
    issues,
    plan,
  };
}

/** Llaves presentes en más de un multisig: reemplazarlas primero cubre más de una vez. */
export function sharedSigners(list: QuantumAssessment[]): { address: Address; kind: SignerKind; multisigs: Address[] }[] {
  const seen = new Map<Address, { address: Address; kind: SignerKind; multisigs: Address[] }>();
  for (const a of list) {
    for (const k of a.keys) {
      const entry = seen.get(k.address) ?? { address: k.address, kind: k.kind, multisigs: [] };
      if (!entry.multisigs.includes(a.multisig)) entry.multisigs.push(a.multisig);
      seen.set(k.address, entry);
    }
  }
  return [...seen.values()]
    .filter((e) => e.multisigs.length > 1)
    .sort((a, b) => b.multisigs.length - a.multisigs.length || a.address.localeCompare(b.address));
}

interface CbomComponent {
  type: "cryptographic-asset";
  "bom-ref": string;
  name: string;
  cryptoProperties: {
    assetType: "algorithm" | "related-crypto-material";
    algorithmProperties?: { primitive: "signature"; curve: string; nistQuantumSecurityLevel: number };
    relatedCryptoMaterialProperties?: { type: "public-key"; algorithmRef: string };
  };
  properties?: { name: string; value: string }[];
}

/** Inventario criptográfico (CBOM) en CycloneDX 1.6. Solo llaves Ed25519: de un programa no conocemos el algoritmo. */
export function toCbom(list: QuantumAssessment[], meta: { timestamp: string; serialNumber: string }) {
  const algorithm: CbomComponent = {
    type: "cryptographic-asset",
    "bom-ref": "alg:ed25519",
    name: "Ed25519",
    cryptoProperties: {
      assetType: "algorithm",
      algorithmProperties: { primitive: "signature", curve: "Ed25519", nistQuantumSecurityLevel: 0 },
    },
  };
  const keys = new Map<Address, { multisigs: Set<Address>; roles: Set<string> }>();
  for (const a of list) {
    for (const k of a.keys) {
      if (k.kind !== "ed25519") continue;
      const entry = keys.get(k.address) ?? { multisigs: new Set(), roles: new Set() };
      entry.multisigs.add(a.multisig);
      for (const p of k.permissions) entry.roles.add(p);
      if (k.limits > 0) entry.roles.add("spending_limit");
      if (k.isConfigAuthority) entry.roles.add("config_authority");
      keys.set(k.address, entry);
    }
  }
  const components: CbomComponent[] = [
    algorithm,
    ...[...keys].map(([address, e]): CbomComponent => ({
      type: "cryptographic-asset",
      "bom-ref": `key:${address}`,
      name: address,
      cryptoProperties: {
        assetType: "related-crypto-material",
        relatedCryptoMaterialProperties: { type: "public-key", algorithmRef: algorithm["bom-ref"] },
      },
      properties: [
        { name: "authdiff:multisigs", value: [...e.multisigs].join(",") },
        { name: "authdiff:roles", value: [...e.roles].join(",") },
      ],
    })),
  ];
  return {
    bomFormat: "CycloneDX" as const,
    specVersion: "1.6" as const,
    serialNumber: meta.serialNumber,
    version: 1,
    metadata: { timestamp: meta.timestamp },
    components,
  };
}
