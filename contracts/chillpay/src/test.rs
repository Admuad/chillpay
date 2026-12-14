extern crate std;
use super::*;
use ed25519_dalek::{Signer, SigningKey};
use soroban_sdk::testutils::Address as _;
use soroban_sdk::{vec, Address, Env};

struct Fixture {
    env: Env,
    client: ChillPayClient<'static>,
    token_client: token::Client<'static>,
    trader: Address,
    driver: Address,
    logger: SigningKey,
    trip_id: u64,
}

fn setup(total: i128, hours: u32) -> Fixture {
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
    let trip_id = client.create_trip(
        &trader,
        &driver,
        &pubkey,
        &sac.address(),
        &total,
        &hours,
        &40,   // 4.0 C threshold
        &2500, // 25% grace
    );
    Fixture { env, client, token_client, trader, driver, logger, trip_id }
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

#[test]
fn cold_hour_pays_full_warm_refunds_partial_prorata() {
    let f = setup(80_000, 8);
    // cold: 2C all hour
    let cold = [(20, 60)];
    let (paid, refunded) = f.client.submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &cold), &sign(&f, 0, 0, &cold));
    assert_eq!((paid, refunded), (10_000, 0));
    // warm: 14C all hour
    let warm = [(140, 60)];
    let (paid, refunded) = f.client.submit_readings(&f.trip_id, &1, &1, &readings(&f.env, &warm), &sign(&f, 1, 1, &warm));
    assert_eq!((paid, refunded), (0, 10_000));
    // grace: 15 warm minutes of 60 = 25% still full
    let grace = [(20, 45), (140, 15)];
    let (paid, refunded) = f.client.submit_readings(&f.trip_id, &2, &2, &readings(&f.env, &grace), &sign(&f, 2, 2, &grace));
    assert_eq!((paid, refunded), (10_000, 0));
    // partial: 30 cold / 30 warm beyond grace -> half
    let partial = [(20, 30), (140, 30)];
    let (paid, refunded) = f.client.submit_readings(&f.trip_id, &3, &3, &readings(&f.env, &partial), &sign(&f, 3, 3, &partial));
    assert_eq!((paid, refunded), (5_000, 5_000));
    // threshold boundary exactly 4C counts cold
    let edge = [(40, 60)];
    let (paid, _) = f.client.submit_readings(&f.trip_id, &4, &4, &readings(&f.env, &edge), &sign(&f, 4, 4, &edge));
    assert_eq!(paid, 10_000);
    assert_eq!(f.token_client.balance(&f.driver), 35_000);
}

#[test]
fn full_trip_conservation_and_settled_status() {
    let f = setup(80_001, 8); // awkward amount: first slice 10001
    for hour in 0..8u32 {
        let parts = if hour == 3 { [(140, 60)] } else { [(20, 60)] };
        f.client.submit_readings(&f.trip_id, &hour, &(hour as u64), &readings(&f.env, &parts), &sign(&f, hour, hour as u64, &parts));
    }
    let trip = f.client.get_trip(&f.trip_id);
    assert_eq!(trip.status, Status::Settled);
    assert_eq!(trip.driver_paid + trip.trader_refunded, 80_001);
    assert_eq!(trip.trader_refunded, 10_000);
    assert_eq!(f.token_client.balance(&f.driver), 70_001);
    assert_eq!(f.token_client.balance(&f.trader), 10_000);
    // settled trip rejects more
    let parts = [(20, 60)];
    assert!(f.client.try_submit_readings(&f.trip_id, &8, &8, &readings(&f.env, &parts), &sign(&f, 8, 8, &parts)).is_err());
}

#[test]
fn rejects_replay_out_of_order_bad_minutes() {
    let f = setup(80_000, 8);
    let cold = [(20, 60)];
    // out of order: hour 1 first
    assert!(f.client.try_submit_readings(&f.trip_id, &1, &0, &readings(&f.env, &cold), &sign(&f, 1, 0, &cold)).is_err());
    // bad minutes: 59
    let short = [(20, 59)];
    assert!(f.client.try_submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &short), &sign(&f, 0, 0, &short)).is_err());
    // valid hour 0 seq 5
    f.client.submit_readings(&f.trip_id, &0, &5, &readings(&f.env, &cold), &sign(&f, 0, 5, &cold));
    // replay same hour
    assert!(f.client.try_submit_readings(&f.trip_id, &0, &6, &readings(&f.env, &cold), &sign(&f, 0, 6, &cold)).is_err());
    // stale seq on next hour
    assert!(f.client.try_submit_readings(&f.trip_id, &1, &5, &readings(&f.env, &cold), &sign(&f, 1, 5, &cold)).is_err());
}

#[test]
#[should_panic]
fn rejects_tampered_temperature() {
    let f = setup(80_000, 8);
    let signed_parts = [(140, 60)]; // logger signed warm
    let sig = sign(&f, 0, 0, &signed_parts);
    let forged = [(20, 60)]; // caller submits cold with warm signature
    f.client.submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &forged), &sig);
}

#[test]
#[should_panic]
fn rejects_wrong_logger_key() {
    let f = setup(80_000, 8);
    let attacker = SigningKey::from_bytes(&[9u8; 32]);
    let cold = [(20, 60)];
    let sig = sign_with(&attacker, &f.env, f.trip_id, 0, 0, &cold);
    f.client.submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &cold), &sig);
}

#[test]
fn cancel_before_start_refunds_full_then_closed() {
    let f = setup(80_000, 8);
    assert_eq!(f.client.cancel_before_start(&f.trip_id), 80_000);
    assert_eq!(f.token_client.balance(&f.trader), 80_000);
    let cold = [(20, 60)];
    assert!(f.client.try_submit_readings(&f.trip_id, &0, &0, &readings(&f.env, &cold), &sign(&f, 0, 0, &cold)).is_err());
}
