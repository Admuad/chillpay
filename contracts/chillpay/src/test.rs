extern crate std;
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::testutils::{Address as _, Ledger as _};
use soroban_sdk::{vec, Address, Env};

struct Fixture {
    env: Env,
    client: ChillPayClient<'static>,
    contract_id: Address,
    token_client: token::Client<'static>,
    trader: Address,
    driver: Address,
    logger: SigningKey,
    border: SigningKey,
    trip_id: u64,
}

fn setup(total: i128, hours: u32) -> Fixture {
    setup_with_dwell_cap(total, hours, 120)
}

fn setup_with_dwell_cap(total: i128, hours: u32, max_dwell_minutes: u32) -> Fixture {
    let env = Env::default();
    env.mock_all_auths();
    let contract_id = env.register(ChillPay, ());
    let client = ChillPayClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let token_client = token::Client::new(&env, &sac.address());
    let trader = Address::generate(&env);
    let driver = Address::generate(&env);
    token::StellarAssetClient::new(&env, &sac.address()).mint(&trader, &total);
    let logger = SigningKey::from_bytes(&[7u8; 32]);
    let pubkey = BytesN::from_array(&env, &logger.verifying_key().to_bytes());
    let border = SigningKey::from_bytes(&[11u8; 32]);
    let border_pubkey = BytesN::from_array(&env, &border.verifying_key().to_bytes());
    let trip_id = client.create_trip(
        &trader,
        &driver,
        &pubkey,
        &sac.address(),
        &total,
        &hours,
        &40,   // 4.0 C threshold
        &2500, // 25% grace
        &border_pubkey,
        &max_dwell_minutes,
    );
    Fixture { env, client, contract_id, token_client, trader, driver, logger, border, trip_id }
}

fn readings(env: &Env, parts: &[(i32, u32)]) -> Vec<Reading> {
    let mut v = vec![env];
    for (t, m) in parts {
        v.push_back(Reading { temp_c_x10: *t, minutes: *m });
    }
    v
}

fn sign(f: &Fixture, hour: u32, seq: u64, parts: &[(i32, u32)]) -> BytesN<64> {
    sign_with(&f.logger, &f.env, f.trip_id, hour, seq, parts)
}

fn sign_with(key: &SigningKey, env: &Env, trip: u64, hour: u32, seq: u64, parts: &[(i32, u32)]) -> BytesN<64> {
    let joined: std::vec::Vec<std::string::String> =
        parts.iter().map(|(t, m)| std::format!("{}:{}", t, m)).collect();
    let msg = std::format!("chillpay/v1|{}|{}|{}|{}", trip, hour, seq, joined.join(","));
    BytesN::from_array(env, &key.sign(msg.as_bytes()).to_bytes())
}

fn zero_sig(env: &Env) -> BytesN<64> {
    BytesN::from_array(env, &[0u8; 64])
}

fn sign_dwell(f: &Fixture, hour: u32, dwell_minutes: u32) -> BytesN<64> {
    sign_dwell_with(&f.border, &f.env, f.trip_id, hour, dwell_minutes)
}

fn sign_dwell_with(key: &SigningKey, env: &Env, trip: u64, hour: u32, dwell_minutes: u32) -> BytesN<64> {
    let msg = std::format!("chillpay-dwell/v1|{}|{}|{}", trip, hour, dwell_minutes);
    BytesN::from_array(env, &key.sign(msg.as_bytes()).to_bytes())
}

/// Submit with no dwell claim (border_sig ignored by the contract).
fn submit(f: &Fixture, hour: u32, seq: u64, parts: &[(i32, u32)]) -> (i128, i128) {
    f.client.submit_readings(
        &f.trip_id, &hour, &seq, &readings(&f.env, parts), &sign(f, hour, seq, parts),
        &0, &zero_sig(&f.env),
    )
}

#[test]
fn cold_hour_pays_full_warm_refunds_partial_prorata() {
    let f = setup(80_000, 8);
    // cold: 2C all hour
    let (paid, refunded) = submit(&f, 0, 0, &[(20, 60)]);
    assert_eq!((paid, refunded), (10_000, 0));
    // warm: 14C all hour
    let (paid, refunded) = submit(&f, 1, 1, &[(140, 60)]);
    assert_eq!((paid, refunded), (0, 10_000));
    // grace: 15 warm minutes of 60 = 25% still full
    let (paid, refunded) = submit(&f, 2, 2, &[(20, 45), (140, 15)]);
    assert_eq!((paid, refunded), (10_000, 0));
    // partial: 30 cold / 30 warm beyond grace -> half
    let (paid, refunded) = submit(&f, 3, 3, &[(20, 30), (140, 30)]);
    assert_eq!((paid, refunded), (5_000, 5_000));
    // threshold boundary exactly 4C counts cold
    let (paid, _) = submit(&f, 4, 4, &[(40, 60)]);
    assert_eq!(paid, 10_000);
    assert_eq!(f.token_client.balance(&f.driver), 35_000);
}

#[test]
fn full_trip_conservation_and_settled_status() {
    let f = setup(80_001, 8); // awkward amount: first slice 10001
    for hour in 0..8u32 {
        let parts = if hour == 3 { [(140, 60)] } else { [(20, 60)] };
        submit(&f, hour, hour as u64, &parts);
    }
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.status, Status::Settled);
    assert_eq!(trip.driver_paid + trip.trader_refunded, 80_001);
    assert_eq!(trip.trader_refunded, 10_000);
    assert_eq!(f.token_client.balance(&f.driver), 70_001);
    assert_eq!(f.token_client.balance(&f.trader), 10_000);
    // settled trip rejects more
    let parts = [(20, 60)];
    assert!(f.client.try_submit_readings(&f.trip_id, &8, &8, &readings(&f.env, &parts), &sign(&f, 8, 8, &parts), &0, &zero_sig(&f.env)).is_err());
    // settled trip cannot be disputed
    assert_eq!(
        f.client.try_raise_dispute(&f.trip_id, &f.trader),
        Err(Ok(Error::TripClosed))
    );
}

#[test]
fn rejects_replay_out_of_order_bad_minutes() {
    let f = setup(80_000, 8);
    let cold = [(20, 60)];
    // out of order: hour 1 first
    assert!(f.client.try_submit_readings(&f.trip_id, &1, &0, &readings(&f.env, &cold), &sign(&f, 1, 0, &cold), &0, &zero_sig(&f.env)).is_err());
    // bad minutes: 59
    let short = [(20, 59)];
    assert!(f.client.try_submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &short), &sign(&f, 0, 0, &short), &0, &zero_sig(&f.env)).is_err());
    // valid hour 0 seq 5
    submit(&f, 0, 5, &cold);
    // replay same hour
    assert!(f.client.try_submit_readings(&f.trip_id, &0, &6, &readings(&f.env, &cold), &sign(&f, 0, 6, &cold), &0, &zero_sig(&f.env)).is_err());
    // stale seq on next hour
    assert!(f.client.try_submit_readings(&f.trip_id, &1, &5, &readings(&f.env, &cold), &sign(&f, 1, 5, &cold), &0, &zero_sig(&f.env)).is_err());
}

#[test]
#[should_panic]
fn rejects_tampered_temperature() {
    let f = setup(80_000, 8);
    let signed_parts = [(140, 60)]; // logger signed warm
    let sig = sign(&f, 0, 0, &signed_parts);
    let forged = [(20, 60)]; // caller submits cold with warm signature
    f.client.submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &forged), &sig, &0, &zero_sig(&f.env));
}

#[test]
#[should_panic]
fn rejects_wrong_logger_key() {
    let f = setup(80_000, 8);
    let attacker = SigningKey::from_bytes(&[9u8; 32]);
    let cold = [(20, 60)];
    let sig = sign_with(&attacker, &f.env, f.trip_id, 0, 0, &cold);
    f.client.submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &cold), &sig, &0, &zero_sig(&f.env));
}

#[test]
fn cancel_before_start_refunds_full_then_closed() {
    let f = setup(80_000, 8);
    assert_eq!(f.client.cancel_before_start(&f.trip_id), 80_000);
    assert_eq!(f.token_client.balance(&f.trader), 80_000);
    let cold = [(20, 60)];
    assert!(f.client.try_submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &cold), &sign(&f, 0, 0, &cold), &0, &zero_sig(&f.env)).is_err());
    // cancelled trip cannot be disputed
    assert_eq!(
        f.client.try_raise_dispute(&f.trip_id, &f.driver),
        Err(Ok(Error::TripClosed))
    );
}

// ---- v2: border dwell ----

#[test]
fn dwell_warm_hour_pays_full_with_valid_border_sig() {
    let f = setup(80_000, 8);
    // Fully warm hour, but the whole hour was attested border dwell:
    // effective warm = 0, driver earns the full slice.
    let warm = [(140, 60)];
    let (paid, refunded) = f.client.submit_readings(
        &f.trip_id, &0, &0, &readings(&f.env, &warm), &sign(&f, 0, 0, &warm),
        &60, &sign_dwell(&f, 0, 60),
    );
    assert_eq!((paid, refunded), (10_000, 0));
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.dwell_used_minutes, 60);
    assert_eq!(f.token_client.balance(&f.driver), 10_000);
}

#[test]
fn dwell_partial_forgiveness_then_grace_and_prorata() {
    let f = setup(80_000, 8);
    // 30 cold / 30 warm, dwell 15 -> effective warm 15 = 25% grace -> full.
    let parts = [(20, 30), (140, 30)];
    let (paid, refunded) = f.client.submit_readings(
        &f.trip_id, &0, &0, &readings(&f.env, &parts), &sign(&f, 0, 0, &parts),
        &15, &sign_dwell(&f, 0, 15),
    );
    assert_eq!((paid, refunded), (10_000, 0));
    // 20 cold / 40 warm, dwell 10 -> effective warm 30, effective cold 30
    // -> beyond grace, pro-rata half.
    let parts = [(20, 20), (140, 40)];
    let (paid, refunded) = f.client.submit_readings(
        &f.trip_id, &1, &1, &readings(&f.env, &parts), &sign(&f, 1, 1, &parts),
        &10, &sign_dwell(&f, 1, 10),
    );
    assert_eq!((paid, refunded), (5_000, 5_000));
    assert_eq!(f.client.get_trip(&f.trip_id).dwell_used_minutes, 25);
}

#[test]
#[should_panic]
fn rejects_tampered_dwell_sig() {
    let f = setup(80_000, 8);
    let warm = [(140, 60)];
    // Border attested 30 dwell minutes; caller inflates the claim to 60.
    let sig = sign_dwell(&f, 0, 30);
    f.client.submit_readings(
        &f.trip_id, &0, &0, &readings(&f.env, &warm), &sign(&f, 0, 0, &warm),
        &60, &sig,
    );
}

#[test]
#[should_panic]
fn rejects_dwell_sig_from_wrong_key() {
    let f = setup(80_000, 8);
    let warm = [(140, 60)];
    // Driver forging a border attestation with the logger key.
    let sig = sign_dwell_with(&f.logger, &f.env, f.trip_id, 0, 60);
    f.client.submit_readings(
        &f.trip_id, &0, &0, &readings(&f.env, &warm), &sign(&f, 0, 0, &warm),
        &60, &sig,
    );
}

#[test]
fn dwell_cap_exceeded_and_over_sixty_error() {
    let f = setup_with_dwell_cap(80_000, 8, 60);
    let warm = [(140, 60)];
    // dwell > 60 in one hour is invalid even with a matching signature.
    assert_eq!(
        f.client.try_submit_readings(
            &f.trip_id, &0, &0, &readings(&f.env, &warm), &sign(&f, 0, 0, &warm),
            &61, &sign_dwell(&f, 0, 61),
        ),
        Err(Ok(Error::InvalidDwell))
    );
    // Spend the whole 60-minute cap on hour 0.
    let (paid, _) = f.client.submit_readings(
        &f.trip_id, &0, &0, &readings(&f.env, &warm), &sign(&f, 0, 0, &warm),
        &60, &sign_dwell(&f, 0, 60),
    );
    assert_eq!(paid, 10_000);
    // One more attested minute on hour 1 exceeds the cumulative cap,
    // even though the border signature itself is valid.
    assert_eq!(
        f.client.try_submit_readings(
            &f.trip_id, &1, &1, &readings(&f.env, &warm), &sign(&f, 1, 1, &warm),
            &1, &sign_dwell(&f, 1, 1),
        ),
        Err(Ok(Error::DwellCapExceeded))
    );
    // Failed claim changed nothing; hour 1 still settles without dwell.
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.dwell_used_minutes, 60);
    assert_eq!(trip.settled_hours, 1);
    let (paid, refunded) = submit(&f, 1, 1, &warm);
    assert_eq!((paid, refunded), (0, 10_000));
}

// ---- v2: dispute pause ----

#[test]
fn dispute_pauses_settlement_and_resolve_resumes() {
    let f = setup(80_000, 8);
    submit(&f, 0, 0, &[(20, 60)]);
    // A stranger cannot dispute.
    let stranger = Address::generate(&f.env);
    assert_eq!(
        f.client.try_raise_dispute(&f.trip_id, &stranger),
        Err(Ok(Error::NotParty))
    );
    // Driver raises; settlement pauses with Error::Disputed.
    f.client.raise_dispute(&f.trip_id, &f.driver);
    assert_eq!(f.client.get_trip(&f.trip_id).dispute_state, DisputeState::Open);
    let cold = [(20, 60)];
    assert_eq!(
        f.client.try_submit_readings(
            &f.trip_id, &1, &1, &readings(&f.env, &cold), &sign(&f, 1, 1, &cold),
            &0, &zero_sig(&f.env),
        ),
        Err(Ok(Error::Disputed))
    );
    // Raising again while open errors.
    assert_eq!(
        f.client.try_raise_dispute(&f.trip_id, &f.trader),
        Err(Ok(Error::AlreadyDisputed))
    );
    // Trader resolves; the same hour/seq now settles (nothing consumed).
    f.client.resolve_dispute(&f.trip_id);
    assert_eq!(f.client.get_trip(&f.trip_id).dispute_state, DisputeState::Resolved);
    let (paid, refunded) = submit(&f, 1, 1, &cold);
    assert_eq!((paid, refunded), (10_000, 0));
    // Resolving with nothing open errors; a fresh dispute can be raised.
    assert_eq!(
        f.client.try_resolve_dispute(&f.trip_id),
        Err(Ok(Error::NotDisputed))
    );
    f.client.raise_dispute(&f.trip_id, &f.trader);
    assert_eq!(f.client.get_trip(&f.trip_id).dispute_state, DisputeState::Open);
    f.client.resolve_dispute(&f.trip_id);
}

// ---- v2: silent logger / last activity ----

#[test]
fn last_activity_recorded_on_create_and_submit() {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_sequence_number(1_000);
    env.ledger().set_timestamp(1_700_000_000);
    // Rebuild the fixture inside this env so create happens at t0.
    let contract_id = env.register(ChillPay, ());
    let client = ChillPayClient::new(&env, &contract_id);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin);
    let trader = Address::generate(&env);
    let driver = Address::generate(&env);
    token::StellarAssetClient::new(&env, &sac.address()).mint(&trader, &80_000);
    let logger = SigningKey::from_bytes(&[7u8; 32]);
    let border = SigningKey::from_bytes(&[11u8; 32]);
    let trip_id = client.create_trip(
        &trader, &driver,
        &BytesN::from_array(&env, &logger.verifying_key().to_bytes()),
        &sac.address(), &80_000, &8, &40, &2500,
        &BytesN::from_array(&env, &border.verifying_key().to_bytes()),
        &120,
    );
    let trip = client.get_trip(&trip_id);
    assert_eq!(trip.last_activity_ledger, 1_000);
    assert_eq!(trip.last_activity_timestamp, 1_700_000_000);
    assert_eq!(trip.dispute_state, DisputeState::None);
    assert_eq!(trip.dwell_used_minutes, 0);
    assert_eq!(trip.max_dwell_minutes, 120);

    // Two silent hours pass, then a batch lands: activity jumps to now.
    env.ledger().set_sequence_number(2_440);
    env.ledger().set_timestamp(1_700_007_200);
    let cold = [(20, 60)];
    let sig = sign_with(&logger, &env, trip_id, 0, 0, &cold);
    client.submit_readings(
        &trip_id, &0, &0, &readings(&env, &cold), &sig, &0, &zero_sig(&env),
    );
    let trip = client.get_trip(&trip_id);
    assert_eq!(trip.last_activity_ledger, 2_440);
    assert_eq!(trip.last_activity_timestamp, 1_700_007_200);
}

// ---- v3: locked-funds exits ----

fn set_time(f: &Fixture, ts: u64) {
    f.env.ledger().set_timestamp(ts);
}

#[test]
fn timeout_before_deadline_reverts_after_pays_exact_remainder() {
    let f = setup(80_000, 8); // created at t=0, expected_end 28_800
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.created_at, 0);
    assert_eq!(trip.expected_end, 28_800);
    assert_eq!(trip.settled_reason, SettledReason::None);
    // Exactly at expected_end + 24h is not yet past it.
    set_time(&f, 28_800 + TIMEOUT_GRACE_SECONDS);
    assert_eq!(
        f.client.try_claim_timeout(&f.trip_id),
        Err(Ok(Error::TimeoutNotReached))
    );
    // One second later anyone can claim; the whole lock refunds.
    set_time(&f, 28_800 + TIMEOUT_GRACE_SECONDS + 1);
    assert_eq!(f.client.claim_timeout(&f.trip_id), 80_000);
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.status, Status::Settled);
    assert_eq!(trip.settled_reason, SettledReason::Timeout);
    assert_eq!(trip.driver_paid, 0);
    assert_eq!(trip.trader_refunded, 80_000);
    assert_eq!(f.token_client.balance(&f.trader), 80_000);
    assert_eq!(f.token_client.balance(&f.contract_id), 0);
    // Double-claim fails.
    assert_eq!(
        f.client.try_claim_timeout(&f.trip_id),
        Err(Ok(Error::TripClosed))
    );
}

#[test]
fn timeout_partial_trip_refunds_only_unproven_rest() {
    let f = setup(80_001, 8); // slices 10001 then 10000 x7
    for hour in 0..3u32 {
        submit(&f, hour, hour as u64, &[(20, 60)]); // 3 cold hours proven
    }
    set_time(&f, 28_800 + TIMEOUT_GRACE_SECONDS + 1);
    // Driver keeps 10001+10000+10000; only the 5 unproven slices refund.
    assert_eq!(f.client.claim_timeout(&f.trip_id), 50_000);
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.settled_hours, 3);
    assert_eq!(trip.driver_paid, 30_001);
    assert_eq!(trip.driver_paid + trip.trader_refunded, 80_001);
    assert_eq!(f.token_client.balance(&f.driver), 30_001);
    assert_eq!(f.token_client.balance(&f.trader), 50_000);
    assert_eq!(f.token_client.balance(&f.contract_id), 0);
}

#[test]
fn stalled_dispute_auto_releases_fresh_dispute_does_not() {
    // 72-hour trip so the 72h dispute clock beats expected_end + 24h.
    let f = setup(72_000, 72);
    for hour in 0..3u32 {
        submit(&f, hour, hour as u64, &[(20, 60)]);
    }
    set_time(&f, 100);
    f.client.raise_dispute(&f.trip_id, &f.driver);
    assert_eq!(f.client.get_trip(&f.trip_id).dispute_opened_at, 100);
    // Fresh dispute: neither clock has run out.
    set_time(&f, 100 + DISPUTE_AUTO_RELEASE_SECONDS);
    assert_eq!(
        f.client.try_claim_timeout(&f.trip_id),
        Err(Ok(Error::TimeoutNotReached))
    );
    // Stalled past 72h: claim closes it, proven slices stay paid.
    set_time(&f, 100 + DISPUTE_AUTO_RELEASE_SECONDS + 1);
    assert_eq!(f.client.claim_timeout(&f.trip_id), 69_000);
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.status, Status::Settled);
    assert_eq!(trip.settled_reason, SettledReason::Timeout);
    assert_eq!(trip.dispute_state, DisputeState::Resolved);
    assert_eq!(trip.driver_paid + trip.trader_refunded, 72_000);
    assert_eq!(f.token_client.balance(&f.contract_id), 0);
}

#[test]
fn mutual_cancel_needs_both_parties() {
    let f = setup(80_000, 8);
    submit(&f, 0, 0, &[(20, 60)]);
    submit(&f, 1, 1, &[(20, 60)]); // 20_000 proven cold
    let stranger = Address::generate(&f.env);
    // Accept with nothing pending, and stranger propose, both fail.
    assert_eq!(
        f.client.try_accept_cancel(&f.trip_id, &f.driver),
        Err(Ok(Error::NoCancelProposal))
    );
    assert_eq!(
        f.client.try_propose_cancel(&f.trip_id, &stranger),
        Err(Ok(Error::NotParty))
    );
    f.client.propose_cancel(&f.trip_id, &f.trader);
    assert_eq!(
        f.client.get_trip(&f.trip_id).cancel_proposed_by,
        Some(f.trader.clone())
    );
    // One-sided: proposer cannot accept their own proposal, a second
    // proposal overwrites nothing, a stranger cannot accept.
    assert_eq!(
        f.client.try_accept_cancel(&f.trip_id, &f.trader),
        Err(Ok(Error::CancelNeedsOtherParty))
    );
    assert_eq!(
        f.client.try_propose_cancel(&f.trip_id, &f.driver),
        Err(Ok(Error::CancelAlreadyProposed))
    );
    assert_eq!(
        f.client.try_accept_cancel(&f.trip_id, &stranger),
        Err(Ok(Error::NotParty))
    );
    // The other party accepts: remainder refunds now, no waiting.
    assert_eq!(f.client.accept_cancel(&f.trip_id, &f.driver), 60_000);
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.status, Status::Settled);
    assert_eq!(trip.settled_reason, SettledReason::MutualCancel);
    assert_eq!(trip.cancel_proposed_by, None);
    assert_eq!(trip.driver_paid + trip.trader_refunded, 80_000);
    assert_eq!(f.token_client.balance(&f.driver), 20_000);
    assert_eq!(f.token_client.balance(&f.trader), 60_000);
    assert_eq!(f.token_client.balance(&f.contract_id), 0);
    // Closed for every exit afterwards.
    assert_eq!(
        f.client.try_accept_cancel(&f.trip_id, &f.driver),
        Err(Ok(Error::TripClosed))
    );
    assert_eq!(
        f.client.try_propose_cancel(&f.trip_id, &f.trader),
        Err(Ok(Error::TripClosed))
    );
    set_time(&f, 28_800 + TIMEOUT_GRACE_SECONDS + 1);
    assert_eq!(
        f.client.try_claim_timeout(&f.trip_id),
        Err(Ok(Error::TripClosed))
    );
}

#[test]
fn claim_after_cancelled_and_completed_reason() {
    let f = setup(80_000, 8);
    f.client.cancel_before_start(&f.trip_id);
    set_time(&f, 28_800 + TIMEOUT_GRACE_SECONDS + 1);
    assert_eq!(
        f.client.try_claim_timeout(&f.trip_id),
        Err(Ok(Error::TripClosed))
    );
    assert_eq!(
        f.client.try_propose_cancel(&f.trip_id, &f.trader),
        Err(Ok(Error::TripClosed))
    );

    let f = setup(80_000, 8);
    for hour in 0..8u32 {
        submit(&f, hour, hour as u64, &[(20, 60)]);
    }
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.status, Status::Settled);
    assert_eq!(trip.settled_reason, SettledReason::Completed);
    assert_eq!(f.token_client.balance(&f.contract_id), 0);
}

#[test]
fn exit_conservation_across_mixed_trips() {
    // Deterministic sweep: awkward totals, partial cold/warm mixes,
    // closed by timeout or mutual cancel. Escrow always ends at zero.
    let mut seed: u64 = 0x9e3779b97f4a7c15;
    let mut next = move || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed
    };
    for i in 0..24 {
        let hours = 1 + (next() % 24) as u32;
        let total = 1 + (next() % 500_000) as i128;
        let f = setup(total, hours);
        let settle = ((next() % (hours as u64 + 1)) as u32).min(hours);
        for hour in 0..settle {
            let parts = if next() % 3 == 0 { [(140, 60)] } else { [(20, 60)] };
            submit(&f, hour, hour as u64, &parts);
        }
        if settle < hours {
            if i % 2 == 0 {
                set_time(&f, hours as u64 * 3600 + TIMEOUT_GRACE_SECONDS + 1);
                f.client.claim_timeout(&f.trip_id);
            } else {
                f.client.propose_cancel(&f.trip_id, &f.driver);
                f.client.accept_cancel(&f.trip_id, &f.trader);
            }
        }
        let trip = f.client.get_trip(&f.trip_id);
        assert_eq!(trip.status, Status::Settled);
        assert_eq!(trip.driver_paid + trip.trader_refunded, total);
        assert_eq!(f.token_client.balance(&f.contract_id), 0);
        assert_eq!(
            f.token_client.balance(&f.driver) + f.token_client.balance(&f.trader),
            total
        );
    }
}
