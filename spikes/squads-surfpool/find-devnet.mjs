// Busca config transactions de Squads v4 existentes en devnet (solo lectura).
import * as sq from "@sqds/multisig";
import { Connection, PublicKey } from "@solana/web3.js";
import bs58 from "bs58";

const conn = new Connection("https://api.devnet.solana.com", "confirmed");
const SQUADS = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
const accs = await conn.getProgramAccounts(SQUADS, {
  filters: [{ memcmp: { offset: 0, bytes: bs58.encode(Buffer.from(sq.accounts.configTransactionDiscriminator)) } }],
  dataSlice: { offset: 0, length: 0 },
});
console.log("config transactions en devnet:", accs.length);
for (const { pubkey } of accs.slice(0, 8)) {
  const tx = await sq.accounts.ConfigTransaction.fromAccountAddress(conn, pubkey);
  console.log(JSON.stringify({ multisig: tx.multisig.toBase58(), index: tx.index.toString(), actions: tx.actions.map((a) => a.__kind) }));
}
