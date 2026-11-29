import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as sq from "@sqds/multisig";
import { PublicKey } from "@solana/web3.js";
import { buildRejectMessage, SQUADS_V4_PROGRAM_ID } from "./index.ts";

const MULTISIG = "BiMq8cEfYuEHVuoeiAGbyxgbGHCBhJeCYUwtdyVoZVDH";
const MEMBER = "PH9jNhR7Xddjq8WuKMwpeU8U25k3bjLdznezqWHrVqr";
const BLOCKHASH = "EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N";

test("proposal_reject: programa, discriminador, firmante y PDA de la propuesta", () => {
  const tx = buildRejectMessage({ multisig: MULTISIG, transactionIndex: "1", member: MEMBER, recentBlockhash: BLOCKHASH, memo: "AuthDiff" });
  const msg = tx.message;
  const keys = msg.staticAccountKeys.map((k) => k.toBase58());

  // Un solo firmante: el miembro, que además paga la comisión.
  assert.equal(msg.header.numRequiredSignatures, 1);
  assert.equal(keys[0], MEMBER);
  assert.equal(msg.recentBlockhash, BLOCKHASH);

  assert.equal(msg.compiledInstructions.length, 1);
  const ix = msg.compiledInstructions[0]!;
  assert.equal(keys[ix.programIdIndex], SQUADS_V4_PROGRAM_ID);

  const expected = createHash("sha256").update("global:proposal_reject").digest().subarray(0, 8);
  assert.deepEqual(Buffer.from(ix.data.subarray(0, 8)), expected);

  const [proposal] = sq.getProposalPda({ multisigPda: new PublicKey(MULTISIG), transactionIndex: 1n });
  const ixKeys = ix.accountKeyIndexes.map((i) => keys[i]);
  assert.deepEqual(ixKeys, [MULTISIG, MEMBER, proposal.toBase58()]);
});

test("el índice de otra transacción cambia la propuesta rechazada", () => {
  const a = buildRejectMessage({ multisig: MULTISIG, transactionIndex: "1", member: MEMBER, recentBlockhash: BLOCKHASH });
  const b = buildRejectMessage({ multisig: MULTISIG, transactionIndex: "2", member: MEMBER, recentBlockhash: BLOCKHASH });
  assert.notDeepEqual(a.message.staticAccountKeys.map(String), b.message.staticAccountKeys.map(String));
});
