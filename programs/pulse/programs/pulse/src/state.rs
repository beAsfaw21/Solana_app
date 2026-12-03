use anchor_lang::prelude::*;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum MarketStatus {
    Created,
    Open,
    Locked,
    Resolving,
    Resolved,
    Cancelled,
    Disputed,
    Refunded,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum PredictionSide {
    Up,
    Down,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum Outcome {
    Up,
    Down,
    TieRefund,
    Cancelled,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum MarketType {
    UpDown,
    BinaryEvent,
}

#[account]
#[derive(InitSpace)]
pub struct PlatformConfig {
    pub admin: Pubkey,
    pub oracle_max_age_secs: u64,
    pub max_confidence_bps: u16,
    pub protocol_fee_bps: u16,
    pub paused: bool,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub market_id: u64,
    pub creator: Pubkey,
    pub market_type: MarketType,
    pub asset_feed_id: [u8; 32],
    pub open_timestamp: i64,
    pub close_timestamp: i64,
    pub reference_price: i64,
    pub reference_expo: i32,
    pub resolution_price: Option<i64>,
    pub status: MarketStatus,
    pub outcome: Option<Outcome>,
    pub up_total: u64,
    pub down_total: u64,
    pub participant_count: u32,
    pub protocol_fee_bps: u16,
    pub settled: bool,
    pub vault_bump: u8,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct UserParticipation {
    pub market: Pubkey,
    pub user: Pubkey,
    pub side: PredictionSide,
    pub amount: u64,
    pub claimed: bool,
    pub placed_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct ResolutionRecord {
    pub market: Pubkey,
    pub resolver: Pubkey,
    pub oracle_price_account: Pubkey,
    pub verified_price: i64,
    pub verified_conf: u64,
    pub publish_time: i64,
    pub resolved_at: i64,
    pub bump: u8,
}
