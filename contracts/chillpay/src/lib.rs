#![no_std]
//! ChillPay: trader locks transport fare; driver earns each hourly slice
//! only for hours the crate stayed cold, proven by a sealed Ed25519 logger.
//! Warm slices refund the trader automatically. Slice math mirrors
//! src/slices.js exactly (integer minor units, grace, pro-rata, conservation).
use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, token, Address, Bytes,
    BytesN, Env, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidTotal = 1,
    InvalidHours = 2,
    TripNotFound = 3,
    TripClosed = 4,
    OutOfOrderHour = 5,
    ReplaySeq = 6,
    BadMinutes = 7,
    AlreadyStarted = 8,
    InvalidGrace = 9,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Status {
    Locked,
    InTransit,
    Settled,
    Cancelled,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Reading {
    pub temp_c_x10: i32,
    pub minutes: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Trip {
    pub id: u64,
    pub trader: Address,
    pub driver: Address,
    pub logger_pubkey: BytesN<32>,
    pub token: Address,
    pub total: i128,
    pub hours: u32,
    pub threshold_c_x10: i32,
    pub grace_bps: u32,
    pub settled_hours: u32,
    pub last_seq: u64,
    pub has_seq: bool,
    pub driver_paid: i128,
    pub trader_refunded: i128,
    pub status: Status,
}

#[contracttype]
pub enum DataKey {
    NextId,
    Trip(u64),
}

fn slice_amount(total: i128, hours: u32, hour: u32) -> i128 {
    let base = total / hours as i128;
    let remainder = total - base * hours as i128;
    if (hour as i128) < remainder { base + 1 } else { base }
}

/// Returns (driver_paid, trader_refunded) for one hour. Mirrors evaluateHour.
fn evaluate_hour(slice: i128, cold_min: u32, total_min: u32, grace_bps: u32) -> (i128, i128) {
    let warm_min = total_min - cold_min;
    // warmFraction <= grace  <=>  warm/total <= grace_bps/10000
    if (warm_min as u64) * 10_000 <= (grace_bps as u64) * (total_min as u64) {
        return (slice, 0);
    }
    // Math.round(slice * cold/total) for non-negative values
    let driver = (slice * cold_min as i128 + (total_min as i128) / 2) / total_min as i128;
    (driver, slice - driver)
}

fn push_u64(env: &Env, buf: &mut Bytes, mut n: u64) {
    if n == 0 {
        buf.push_back(b'0');
        return;
    }
    let mut tmp = [0u8; 20];
    let mut i = 0;
    while n > 0 {
        tmp[i] = b'0' + (n % 10) as u8;
        n /= 10;
        i += 1;
    }
    while i > 0 {
        i -= 1;
        buf.push_back(tmp[i]);
    }
    let _ = env;
}

fn push_i32(env: &Env, buf: &mut Bytes, n: i32) {
    if n < 0 {
        buf.push_back(b'-');
        push_u64(env, buf, (-(n as i64)) as u64);
    } else {
        push_u64(env, buf, n as u64);
    }
}

/// Canonical signed form, byte-identical to src/logger.js canonicalBatch:
/// chillpay/v1|<tripId>|<hour>|<seq>|<tempCx10>:<minutes>,...
fn canonical(env: &Env, trip_id: u64, hour: u32, seq: u64, readings: &Vec<Reading>) -> Bytes {
    let mut buf = Bytes::from_slice(env, b"chillpay/v1|");
    push_u64(env, &mut buf, trip_id);
    buf.push_back(b'|');
    push_u64(env, &mut buf, hour as u64);
    buf.push_back(b'|');
    push_u64(env, &mut buf, seq);
    buf.push_back(b'|');
    for (i, r) in readings.iter().enumerate() {
        if i > 0 {
            buf.push_back(b',');
        }
        push_i32(env, &mut buf, r.temp_c_x10);
        buf.push_back(b':');
        push_u64(env, &mut buf, r.minutes as u64);
    }
    buf
}

#[contract]
pub struct ChillPay;

#[contractimpl]
impl ChillPay {
    pub fn create_trip(
        env: Env,
        trader: Address,
        driver: Address,
        logger_pubkey: BytesN<32>,
        token_addr: Address,
        total: i128,
        hours: u32,
        threshold_c_x10: i32,
        grace_bps: u32,
    ) -> Result<u64, Error> {
        trader.require_auth();
        if total <= 0 {
            return Err(Error::InvalidTotal);
        }
        if hours == 0 || hours > 168 {
            return Err(Error::InvalidHours);
        }
        if grace_bps > 10_000 {
            return Err(Error::InvalidGrace);
        }
        let id: u64 = env.storage().instance().get(&DataKey::NextId).unwrap_or(1);
        env.storage().instance().set(&DataKey::NextId, &(id + 1));
        token::Client::new(&env, &token_addr).transfer(
            &trader,
            &env.current_contract_address(),
            &total,
        );
        let trip = Trip {
            id,
            trader,
            driver,
            logger_pubkey,
            token: token_addr,
            total,
            hours,
            threshold_c_x10,
            grace_bps,
            settled_hours: 0,
            last_seq: 0,
            has_seq: false,
            driver_paid: 0,
            trader_refunded: 0,
            status: Status::Locked,
        };
        env.storage().persistent().set(&DataKey::Trip(id), &trip);
        env.events()
            .publish((symbol_short!("created"), id), total);
        Ok(id)
    }

    /// Settle one hour from a signed logger batch. Verdict is computed
    /// on-chain from readings, never supplied by the caller. Anyone may
    /// relay; only the sealed logger key can produce a valid batch.
    pub fn submit_readings(
        env: Env,
        trip_id: u64,
        hour: u32,
        seq: u64,
        readings: Vec<Reading>,
        logger_sig: BytesN<64>,
    ) -> Result<(i128, i128), Error> {
        let mut trip: Trip = env
            .storage()
            .persistent()
            .get(&DataKey::Trip(trip_id))
            .ok_or(Error::TripNotFound)?;
        if trip.status == Status::Settled || trip.status == Status::Cancelled {
            return Err(Error::TripClosed);
        }
        if hour != trip.settled_hours {
            return Err(Error::OutOfOrderHour);
        }
        if trip.has_seq && seq <= trip.last_seq {
            return Err(Error::ReplaySeq);
        }
        let mut total_min: u32 = 0;
        let mut cold_min: u32 = 0;
        for r in readings.iter() {
            if r.minutes == 0 {
                return Err(Error::BadMinutes);
            }
            total_min += r.minutes;
            if r.temp_c_x10 <= trip.threshold_c_x10 {
                cold_min += r.minutes;
            }
        }
        if total_min != 60 {
            return Err(Error::BadMinutes);
        }
        // Panics (rejects tx) on wrong key or tampered readings.
        let msg = canonical(&env, trip_id, hour, seq, &readings);
        env.crypto()
            .ed25519_verify(&trip.logger_pubkey, &msg, &logger_sig);

        let slice = slice_amount(trip.total, trip.hours, hour);
        let (driver_paid, trader_refunded) =
            evaluate_hour(slice, cold_min, total_min, trip.grace_bps);
        let token_client = token::Client::new(&env, &trip.token);
        if driver_paid > 0 {
            token_client.transfer(&env.current_contract_address(), &trip.driver, &driver_paid);
        }
        if trader_refunded > 0 {
            token_client.transfer(
                &env.current_contract_address(),
                &trip.trader,
                &trader_refunded,
            );
        }
        trip.driver_paid += driver_paid;
        trip.trader_refunded += trader_refunded;
        trip.settled_hours += 1;
        trip.last_seq = seq;
        trip.has_seq = true;
        trip.status = if trip.settled_hours >= trip.hours {
            Status::Settled
        } else {
            Status::InTransit
        };
        env.storage().persistent().set(&DataKey::Trip(trip_id), &trip);
        env.events().publish(
            (symbol_short!("settled"), trip_id, hour),
            (driver_paid, trader_refunded),
        );
        Ok((driver_paid, trader_refunded))
    }

    pub fn cancel_before_start(env: Env, trip_id: u64) -> Result<i128, Error> {
        let mut trip: Trip = env
            .storage()
            .persistent()
            .get(&DataKey::Trip(trip_id))
            .ok_or(Error::TripNotFound)?;
        trip.trader.require_auth();
        if trip.settled_hours > 0 {
            return Err(Error::AlreadyStarted);
        }
        if trip.status == Status::Cancelled || trip.status == Status::Settled {
            return Err(Error::TripClosed);
        }
        token::Client::new(&env, &trip.token).transfer(
            &env.current_contract_address(),
            &trip.trader,
            &trip.total,
        );
        trip.trader_refunded = trip.total;
        trip.status = Status::Cancelled;
        env.storage().persistent().set(&DataKey::Trip(trip_id), &trip);
        env.events()
            .publish((symbol_short!("cancelled"), trip_id), trip.total);
        Ok(trip.total)
    }

    pub fn get_trip(env: Env, trip_id: u64) -> Result<Trip, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Trip(trip_id))
            .ok_or(Error::TripNotFound)
    }
}

#[cfg(test)]
mod test;
