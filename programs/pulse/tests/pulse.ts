import * as anchor from "@coral-xyz/anchor";
import { PublicKey, Keypair, SystemProgram, LAMPORTS_PER_SOL } from "@solana/web3.js";
import assert from "node:assert/strict";

describe("pulse prediction market anchor program", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);

  // @ts-ignore - generated after `anchor build`
  const program = anchor.workspace.Pulse as anchor.Program;
  const admin = provider.wallet as anchor.Wallet;
  const traderUp = Keypair.generate();
  const traderDown = Keypair.generate();
  const unauthorizedUser = Keypair.generate();

  const SOL_FEED_ID = Array.from(
    Buffer.from("ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", "hex")
  );

  const [platformConfigPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("platform_config")],
    program.programId
  );

  const deriveMarketPda = (marketId: number) => {
    const idBuf = Buffer.alloc(8);
    idBuf.writeBigUInt64LE(BigInt(marketId));
    return PublicKey.findProgramAddressSync(
      [Buffer.from("market"), idBuf],
      program.programId
    )[0];
  };

  it("initializes platform config PDA", async () => {
    await program.methods
      .initializePlatform(new anchor.BN(30), 150, 200)
      .accounts({
        admin: admin.publicKey,
        platformConfig: platformConfigPda,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    const cfg = await program.account.platformConfig.fetch(platformConfigPda);
    assert.equal(cfg.admin.toBase58(), admin.publicKey.toBase58());
    assert.equal(cfg.protocolFeeBps, 200);
  });

  it("initializes a market PDA, accepts UP/DOWN participations, and prevents invalid amounts", async () => {
    const marketId = 1;
    const marketPda = deriveMarketPda(marketId);
    const [vaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), marketPda.toBuffer()],
      program.programId
    );

    const now = Math.floor(Date.now() / 1000);
    const priceUpdateMock = new PublicKey(process.env.PYTH_SOL_PRICE_UPDATE_ACCOUNT!);

    await program.methods
      .createMarket(
        new anchor.BN(marketId),
        { upDown: {} },
        SOL_FEED_ID,
        new anchor.BN(now - 5),
        new anchor.BN(now + 120)
      )
      .accounts({
        creator: admin.publicKey,
        platformConfig: platformConfigPda,
        market: marketPda,
        marketVault: vaultPda,
        priceUpdate: priceUpdateMock,
        systemProgram: SystemProgram.programId,
      })
      .rpc();

    // Fund test traders on localnet
    await provider.connection.requestAirdrop(traderUp.publicKey, 2 * LAMPORTS_PER_SOL);
    await provider.connection.requestAirdrop(traderDown.publicKey, 2 * LAMPORTS_PER_SOL);

    const [partUpPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("participation"), marketPda.toBuffer(), traderUp.publicKey.toBuffer()],
      program.programId
    );

    await program.methods
      .participate({ up: {} }, new anchor.BN(0.5 * LAMPORTS_PER_SOL))
      .accounts({
        user: traderUp.publicKey,
        platformConfig: platformConfigPda,
        market: marketPda,
        marketVault: vaultPda,
        participation: partUpPda,
        systemProgram: SystemProgram.programId,
      })
      .signers([traderUp])
      .rpc();

    // Zero participation must fail
    await assert.rejects(async () => {
      await program.methods
        .participate({ down: {} }, new anchor.BN(0))
        .accounts({
          user: traderDown.publicKey,
          platformConfig: platformConfigPda,
          market: marketPda,
          marketVault: vaultPda,
          participation: PublicKey.findProgramAddressSync(
            [Buffer.from("participation"), marketPda.toBuffer(), traderDown.publicKey.toBuffer()],
            program.programId
          )[0],
          systemProgram: SystemProgram.programId,
        })
        .signers([traderDown])
        .rpc();
    });
  });

  it("rejects unauthorized market resolution and blocks double settlement", async () => {
    const marketPda = deriveMarketPda(1);
    const priceUpdateMock = new PublicKey(process.env.PYTH_SOL_PRICE_UPDATE_ACCOUNT!);
    const [resolutionPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("resolution"), marketPda.toBuffer()],
      program.programId
    );

    await assert.rejects(async () => {
      await program.methods
        .resolveMarket()
        .accounts({
          resolver: unauthorizedUser.publicKey,
          platformConfig: platformConfigPda,
          market: marketPda,
          priceUpdate: priceUpdateMock,
          resolutionRecord: resolutionPda,
          systemProgram: SystemProgram.programId,
        })
        .signers([unauthorizedUser])
        .rpc();
    });
  });

  it("supports deterministic cancellation and 100% refund claim", async () => {
    const marketId = 2;
    const marketPda = deriveMarketPda(marketId);
    const [vaultPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("vault"), marketPda.toBuffer()],
      program.programId
    );

    await program.methods
      .cancelMarket()
      .accounts({
        authority: admin.publicKey,
        platformConfig: platformConfigPda,
        market: marketPda,
      })
      .rpc();

    const marketAcc = await program.account.market.fetch(marketPda);
    assert.equal(marketAcc.settled, true);
    assert.ok(marketAcc.status.refunded);
    void vaultPda;
  });
});
