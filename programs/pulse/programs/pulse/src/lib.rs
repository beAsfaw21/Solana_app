use anchor_lang::prelude::*;
use anchor_lang::system_program;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

pub mod errors;
pub mod state;

use errors::PulseError;
use state::*;

declare_id!("Pu1seMarket11111111111111111111111111111111");

#[program]
pub mod pulse {
    use super::*;

    pub fn initialize_platform(
        ctx: Context<InitializePlatform>,
        oracle_max_age_secs: u64,
        max_confidence_bps: u16,
        protocol_fee_bps: u16,
    ) -> Result<()> {
        require!(protocol_fee_bps <= 1000, PulseError::InvalidAmount);
        let config = &mut ctx.accounts.platform_config;
        config.admin = ctx.accounts.admin.key();
        config.oracle_max_age_secs = oracle_max_age_secs;
        config.max_confidence_bps = max_confidence_bps;
        config.protocol_fee_bps = protocol_fee_bps;
        config.paused = false;
        config.bump = ctx.bumps.platform_config;
        Ok(())
    }

    pub fn create_market(
        ctx: Context<CreateMarket>,
        market_id: u64,
        market_type: MarketType,
        asset_feed_id: [u8; 32],
        open_timestamp: i64,
        close_timestamp: i64,
    ) -> Result<()> {
        let config = &ctx.accounts.platform_config;
        require!(!config.paused, PulseError::ProtocolPaused);
        require!(close_timestamp > open_timestamp, PulseError::InvalidTimestamps);

        let clock = Clock::get()?;
        let pyth_price = ctx
            .accounts
            .price_update
            .get_price_no_older_than(&clock, config.oracle_max_age_secs, &asset_feed_id)
            .map_err(|_| error!(PulseError::StaleOraclePrice))?;

        validate_confidence(pyth_price.price, pyth_price.conf, config.max_confidence_bps)?;

        let market = &mut ctx.accounts.market;
        market.market_id = market_id;
        market.creator = ctx.accounts.creator.key();
        market.market_type = market_type;
        market.asset_feed_id = asset_feed_id;
        market.open_timestamp = open_timestamp;
        market.close_timestamp = close_timestamp;
        market.reference_price = pyth_price.price;
        market.reference_expo = pyth_price.exponent;
        market.resolution_price = None;
        market.status = if clock.unix_timestamp >= open_timestamp {
            MarketStatus::Open
        } else {
            MarketStatus::Created
        };
        market.outcome = None;
        market.up_total = 0;
        market.down_total = 0;
        market.participant_count = 0;
        market.protocol_fee_bps = config.protocol_fee_bps;
        market.settled = false;
        market.vault_bump = ctx.bumps.market_vault;
        market.bump = ctx.bumps.market;

        emit!(MarketCreated {
            market: market.key(),
            market_id,
            reference_price: pyth_price.price,
            open_timestamp,
            close_timestamp,
        });

        Ok(())
    }

    pub fn participate(
        ctx: Context<Participate>,
        side: PredictionSide,
        amount: u64,
    ) -> Result<()> {
        let config = &ctx.accounts.platform_config;
        require!(!config.paused, PulseError::ProtocolPaused);
        require!(amount > 0, PulseError::InvalidAmount);

        let clock = Clock::get()?;
        let market = &mut ctx.accounts.market;

        if market.status == MarketStatus::Created && clock.unix_timestamp >= market.open_timestamp {
            market.status = MarketStatus::Open;
        }

        require!(market.status == MarketStatus::Open, PulseError::MarketNotOpen);
        require!(clock.unix_timestamp < market.close_timestamp, PulseError::MarketClosed);

        let participation = &mut ctx.accounts.participation;
        if participation.amount == 0 {
            participation.market = market.key();
            participation.user = ctx.accounts.user.key();
            participation.side = side;
            participation.claimed = false;
            participation.placed_at = clock.unix_timestamp;
            participation.bump = ctx.bumps.participation;
            market.participant_count = market
                .participant_count
                .checked_add(1)
                .ok_or(PulseError::ArithmeticOverflow)?;
        } else {
            require!(participation.side == side, PulseError::SideMismatch);
        }

        // Transfer participation lamports into Market Vault PDA
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.user.to_account_info(),
                    to: ctx.accounts.market_vault.to_account_info(),
                },
            ),
            amount,
        )?;

        participation.amount = participation
            .amount
            .checked_add(amount)
            .ok_or(PulseError::ArithmeticOverflow)?;

        match side {
            PredictionSide::Up => {
                market.up_total = market
                    .up_total
                    .checked_add(amount)
                    .ok_or(PulseError::ArithmeticOverflow)?;
            }
            PredictionSide::Down => {
                market.down_total = market
                    .down_total
                    .checked_add(amount)
                    .ok_or(PulseError::ArithmeticOverflow)?;
            }
        }

        emit!(ParticipationPlaced {
            market: market.key(),
            user: ctx.accounts.user.key(),
            side,
            amount,
        });

        Ok(())
    }

    pub fn lock_market(ctx: Context<LockMarket>) -> Result<()> {
        let clock = Clock::get()?;
        let market = &mut ctx.accounts.market;
        require!(market.status == MarketStatus::Open, PulseError::InvalidStateTransition);
        require!(clock.unix_timestamp >= market.close_timestamp, PulseError::MarketNotReadyToLock);
        market.status = MarketStatus::Locked;
        Ok(())
    }

    pub fn resolve_market(ctx: Context<ResolveMarket>) -> Result<()> {
        let config = &ctx.accounts.platform_config;
        require_keys_eq!(ctx.accounts.resolver.key(), config.admin, PulseError::UnauthorizedResolver);

        let clock = Clock::get()?;
        let market = &mut ctx.accounts.market;
        require!(!market.settled, PulseError::AlreadySettled);

        if market.status == MarketStatus::Open && clock.unix_timestamp >= market.close_timestamp {
            market.status = MarketStatus::Locked;
        }
        require!(
            market.status == MarketStatus::Locked || market.status == MarketStatus::Disputed,
            PulseError::InvalidStateTransition
        );

        let pyth_price = ctx
            .accounts
            .price_update
            .get_price_no_older_than(&clock, config.oracle_max_age_secs, &market.asset_feed_id)
            .map_err(|_| error!(PulseError::StaleOraclePrice))?;

        validate_confidence(pyth_price.price, pyth_price.conf, config.max_confidence_bps)?;

        let outcome = if pyth_price.price > market.reference_price {
            Outcome::Up
        } else if pyth_price.price < market.reference_price {
            Outcome::Down
        } else {
            Outcome::TieRefund
        };

        market.resolution_price = Some(pyth_price.price);
        market.outcome = Some(outcome);
        market.settled = true;
        market.status = if outcome == Outcome::TieRefund {
            MarketStatus::Refunded
        } else {
            MarketStatus::Resolved
        };

        let record = &mut ctx.accounts.resolution_record;
        record.market = market.key();
        record.resolver = ctx.accounts.resolver.key();
        record.oracle_price_account = ctx.accounts.price_update.key();
        record.verified_price = pyth_price.price;
        record.verified_conf = pyth_price.conf;
        record.publish_time = pyth_price.publish_time;
        record.resolved_at = clock.unix_timestamp;
        record.bump = ctx.bumps.resolution_record;

        emit!(MarketResolved {
            market: market.key(),
            outcome,
            verified_price: pyth_price.price,
        });

        Ok(())
    }

    pub fn cancel_market(ctx: Context<CancelMarket>) -> Result<()> {
        let config = &ctx.accounts.platform_config;
        require_keys_eq!(ctx.accounts.authority.key(), config.admin, PulseError::UnauthorizedResolver);

        let market = &mut ctx.accounts.market;
        require!(!market.settled, PulseError::AlreadySettled);
        market.outcome = Some(Outcome::Cancelled);
        market.status = MarketStatus::Refunded;
        market.settled = true;
        Ok(())
    }

    pub fn claim_payout(ctx: Context<ClaimPayout>) -> Result<()> {
        let market = &ctx.accounts.market;
        require!(market.settled, PulseError::MarketNotSettled);

        let participation = &mut ctx.accounts.participation;
        require!(!participation.claimed, PulseError::AlreadyClaimed);
        require_keys_eq!(participation.user, ctx.accounts.user.key(), PulseError::UnauthorizedResolver);

        let outcome = market.outcome.ok_or(PulseError::MarketNotSettled)?;
        let payout: u64 = match outcome {
            Outcome::TieRefund | Outcome::Cancelled => participation.amount,
            Outcome::Up | Outcome::Down => {
                let is_winner = (outcome == Outcome::Up && participation.side == PredictionSide::Up)
                    || (outcome == Outcome::Down && participation.side == PredictionSide::Down);
                require!(is_winner, PulseError::NothingToClaim);

                let winning_pool = if outcome == Outcome::Up {
                    market.up_total
                } else {
                    market.down_total
                };
                let losing_pool = if outcome == Outcome::Up {
                    market.down_total
                } else {
                    market.up_total
                };

                if losing_pool == 0 {
                    participation.amount
                } else {
                    let total_pool = (market.up_total as u128)
                        .checked_add(market.down_total as u128)
                        .ok_or(PulseError::ArithmeticOverflow)?;
                    let net_bps = 10_000u128
                        .checked_sub(market.protocol_fee_bps as u128)
                        .ok_or(PulseError::ArithmeticOverflow)?;
                    let distributable = total_pool
                        .checked_mul(net_bps)
                        .ok_or(PulseError::ArithmeticOverflow)?
                        .checked_div(10_000)
                        .ok_or(PulseError::ArithmeticOverflow)?;
                    let share = (participation.amount as u128)
                        .checked_mul(distributable)
                        .ok_or(PulseError::ArithmeticOverflow)?
                        .checked_div(winning_pool as u128)
                        .ok_or(PulseError::ArithmeticOverflow)?;
                    u64::try_from(share).map_err(|_| error!(PulseError::ArithmeticOverflow))?
                }
            }
        };

        participation.claimed = true;

        let market_key = market.key();
        let vault_seeds: &[&[u8]] = &[b"vault", market_key.as_ref(), &[market.vault_bump]];
        system_program::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.market_vault.to_account_info(),
                    to: ctx.accounts.user.to_account_info(),
                },
                &[vault_seeds],
            ),
            payout,
        )?;

        Ok(())
    }
}

fn validate_confidence(price: i64, conf: u64, max_confidence_bps: u16) -> Result<()> {
    require!(price > 0, PulseError::StaleOraclePrice);
    let abs_price = price.unsigned_abs() as u128;
    let conf_bps = (conf as u128)
        .checked_mul(10_000)
        .ok_or(PulseError::ArithmeticOverflow)?
        .checked_div(abs_price)
        .ok_or(PulseError::ArithmeticOverflow)?;
    require!(conf_bps <= max_confidence_bps as u128, PulseError::ConfidenceTooWide);
    Ok(())
}

#[derive(Accounts)]
pub struct InitializePlatform<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + PlatformConfig::INIT_SPACE,
        seeds = [b"platform_config"],
        bump
    )]
    pub platform_config: Account<'info, PlatformConfig>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(market_id: u64)]
pub struct CreateMarket<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(seeds = [b"platform_config"], bump = platform_config.bump)]
    pub platform_config: Account<'info, PlatformConfig>,
    #[account(
        init,
        payer = creator,
        space = 8 + Market::INIT_SPACE,
        seeds = [b"market", market_id.to_le_bytes().as_ref()],
        bump
    )]
    pub market: Account<'info, Market>,
    /// CHECK: PDA vault holding native lamport escrows for this market
    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump
    )]
    pub market_vault: SystemAccount<'info>,
    pub price_update: Account<'info, PriceUpdateV2>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Participate<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(seeds = [b"platform_config"], bump = platform_config.bump)]
    pub platform_config: Account<'info, PlatformConfig>,
    #[account(mut)]
    pub market: Account<'info, Market>,
    /// CHECK: PDA vault holding native lamport escrows for this market
    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump
    )]
    pub market_vault: SystemAccount<'info>,
    #[account(
        init_if_needed,
        payer = user,
        space = 8 + UserParticipation::INIT_SPACE,
        seeds = [b"participation", market.key().as_ref(), user.key().as_ref()],
        bump
    )]
    pub participation: Account<'info, UserParticipation>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct LockMarket<'info> {
    #[account(mut)]
    pub market: Account<'info, Market>,
}

#[derive(Accounts)]
pub struct ResolveMarket<'info> {
    #[account(mut)]
    pub resolver: Signer<'info>,
    #[account(seeds = [b"platform_config"], bump = platform_config.bump)]
    pub platform_config: Account<'info, PlatformConfig>,
    #[account(mut)]
    pub market: Account<'info, Market>,
    pub price_update: Account<'info, PriceUpdateV2>,
    #[account(
        init,
        payer = resolver,
        space = 8 + ResolutionRecord::INIT_SPACE,
        seeds = [b"resolution", market.key().as_ref()],
        bump
    )]
    pub resolution_record: Account<'info, ResolutionRecord>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CancelMarket<'info> {
    pub authority: Signer<'info>,
    #[account(seeds = [b"platform_config"], bump = platform_config.bump)]
    pub platform_config: Account<'info, PlatformConfig>,
    #[account(mut)]
    pub market: Account<'info, Market>,
}

#[derive(Accounts)]
pub struct ClaimPayout<'info> {
    #[account(mut)]
    pub user: Signer<'info>,
    #[account(mut)]
    pub market: Account<'info, Market>,
    /// CHECK: PDA vault holding native lamport escrows for this market
    #[account(
        mut,
        seeds = [b"vault", market.key().as_ref()],
        bump = market.vault_bump
    )]
    pub market_vault: SystemAccount<'info>,
    #[account(
        mut,
        seeds = [b"participation", market.key().as_ref(), user.key().as_ref()],
        bump = participation.bump
    )]
    pub participation: Account<'info, UserParticipation>,
    pub system_program: Program<'info, System>,
}

#[event]
pub struct MarketCreated {
    pub market: Pubkey,
    pub market_id: u64,
    pub reference_price: i64,
    pub open_timestamp: i64,
    pub close_timestamp: i64,
}

#[event]
pub struct ParticipationPlaced {
    pub market: Pubkey,
    pub user: Pubkey,
    pub side: PredictionSide,
    pub amount: u64,
}

#[event]
pub struct MarketResolved {
    pub market: Pubkey,
    pub outcome: Outcome,
    pub verified_price: i64,
}
