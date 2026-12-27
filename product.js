'use strict';
/* ChillPay product app.
   Trader creates a trip, the fare locks on Stellar testnet, the logger key
   seals, the driver joins by trip code, and each hour settles from a signed
   simulator batch. Keys are throwaway testnet keys made in this browser and
   kept only in this browser's local history. Hashes appear only after the
   network confirms them. A failed lock saves a local draft with a retry
   path and invents nothing. */
(function () {
  var W = window.ChillPayWiring;
  var P = window.ChillPayProduct;
  var F = window.ChillPayFlow;
  var X = window.ChillPayCrossBorder;
  var STORE_KEY = 'chillpay.trips.v1';
  var WALLET_KEY = 'chillpay.wallet.v1';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function naira(n) { return '₦' + Math.round(n).toLocaleString('en-NG'); }
  function uid() { return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  var trips = loadTrips().map(normalizeTrip);
  var wallet = loadWallet();
  var active = null;      // trip record shown in the workspace
  var cooling = true;
  var dwellNextHour = false;
  var readOnlyTimer = null;
  var busy = false;
  var submitAttempted = false;
  var selectedDriverId = 'ibrahim'; // demo board pick, changeable

  // Legacy trips locked before the assignment flow existed count as
  // assigned and sealed, so old history still opens and settles.
  function normalizeTrip(trip) {
    if (!trip.flowState) {
      if (trip.status === 'locked') {
        trip.flowState = 'assigned'; trip.status = 'assigned';
        trip.assignment = { status: 'assigned', driverId: null,
          driverName: trip.driverName, source: 'code' };
        trip.sealConfirmed = true;
      } else if (trip.status === 'in-transit' || trip.status === 'settled') {
        trip.flowState = trip.status;
        trip.assignment = trip.assignment || { status: 'assigned', driverName: trip.driverName };
        trip.sealConfirmed = true;
      } else {
        trip.flowState = trip.status || 'open';
        trip.assignment = trip.assignment || { status: 'none', driverName: trip.driverName };
      }
    }
    if (trip.sealConfirmed == null) trip.sealConfirmed = false;
    return trip;
  }
  function loadWallet() {
    try {
      var raw = localStorage.getItem(WALLET_KEY);
      return raw ? F.cloneWallet(JSON.parse(raw)) : F.newWallet();
    } catch (e) { return F.newWallet(); }
  }
  function saveWallet() {
    try { localStorage.setItem(WALLET_KEY, JSON.stringify(wallet)); } catch (e) { /* blocked */ }
  }
  function refCode(prefix) {
    return prefix + '-' + Date.now().toString(36).toUpperCase() +
      Math.random().toString(36).slice(2, 6).toUpperCase();
  }

  function loadTrips() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }
  function saveTrips() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(trips)); } catch (e) { /* storage full or blocked */ }
  }
  function persist(trip) {
    if (!trip.readOnly) { trips = P.upsertTrip(trips, trip); saveTrips(); }
    active = trip;
  }
  function logActivity(trip, kind, meta) {
    try {
      var map = { invited: 'invite', accepted: 'accept', rejected: 'reject', expired: 'expire',
        funded: 'fund', sealed: 'seal', cancelled: 'cancel', completed: 'complete',
        'dispute-opened': 'dispute', 'dispute-resolved': 'dispute', 'logger-silent': 'silent',
        'timeout-claimed': 'timeout', 'cancel-proposed': 'cancel-proposed',
        'cancel-accepted': 'cancel-accepted' };
      var ev = X.makeEvent(map[kind] || kind, trip,
        Object.assign({ at: new Date().toISOString() }, meta || {}));
      trip.activity = X.sortEvents((trip.activity || []).concat([ev]), 'desc').slice(0, 60);
    } catch (e) { /* activity never blocks money movement */ }
  }
  function quoteFor(trip) {
    try { return X.quote(trip.fareNaira, trip.hours, trip.corridorId || 'lagos-accra'); }
    catch (e) { return null; }
  }
  function cedisFor(trip, baseUnits) {
    var q = quoteFor(trip);
    if (!q || !trip.totalStroops) return '';
    var micro = Math.round(Number(baseUnits) / 10);
    return X.formatDriverMinor(X.usdcMicroToDriverMinor(micro, q.corridorId), q.corridorId);
  }

  /* ---------- views ---------- */
  var segs = Array.prototype.slice.call(document.querySelectorAll('.seg'));
  function showView(name) {
    segs.forEach(function (s) {
      var on = s.getAttribute('data-view') === name;
      s.classList.toggle('is-active', on);
      s.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    ['new', 'drivers', 'join', 'wallet', 'history'].forEach(function (v) { $('view-' + v).hidden = v !== name; });
    if (name === 'history') renderHistory();
    if (name === 'drivers') renderBoard();
    if (name === 'join') renderInbox();
    if (name === 'wallet') renderWallet();
  }
  segs.forEach(function (s) {
    s.addEventListener('click', function () { showView(s.getAttribute('data-view')); });
  });

  /* ---------- create form + preview ---------- */
  var form = $('tripForm');
  function readForm() {
    var data = {};
    ['traderName', 'driverName', 'from', 'to', 'cargo', 'thresholdC', 'hours', 'fareNaira', 'graceMinutes', 'corridorId']
      .forEach(function (k) { data[k] = form.elements[k].value; });
    return data;
  }
  function paintErrors(errors) {
    Object.keys(errors || {}).length; // no-op keeps shape obvious
    ['traderName', 'driverName', 'from', 'to', 'cargo', 'thresholdC', 'hours', 'fareNaira', 'graceMinutes', 'corridorId']
      .forEach(function (k) {
        var slot = form.querySelector('[data-error="' + k + '"]');
        var msg = (errors && errors[k]) || '';
        slot.textContent = msg;
        form.elements[k].setAttribute('aria-invalid', msg ? 'true' : 'false');
      });
  }
  function renderPreview() {
    var checked = P.validateTripInput(readForm());
    if (submitAttempted) paintErrors(checked.errors);
    if (!checked.ok) {
      $('previewSummary').textContent = 'Fix the fields on the left to see the hourly slices.';
      $('previewSlices').innerHTML = '';
      var first = Object.keys(checked.errors)[0];
      $('mirrorNote').textContent = checked.errors[first];
      return checked;
    }
    var v = checked.value;
    var q = X.quote(v.fareNaira, v.hours, v.corridorId);
    $('mirrorNote').textContent = q.lines.join(' ');
    renderDriverChoice(v);
    $('previewSummary').textContent = v.from + ' to ' + v.to + ' · ' + v.hours + ' hours · limit ' +
      v.thresholdC + '°C · ' + v.graceMinutes + ' warm minutes of grace per hour.';
    $('previewSlices').innerHTML = P.previewSlices(v).map(function (s, i) {
      return '<li class="preview-slice" style="animation-delay:' + (i * 45) + 'ms">' +
        '<span class="hr">HOUR ' + (s.hour + 1) + '</span>' +
        '<span class="amt">' + naira(s.naira) + '</span>' +
        '<span class="xlm">' + W.formatUsdc(s.stroops) + ' escrow · driver earns ' +
        X.formatDriverMinor(X.usdcMicroToDriverMinor(Math.round(s.stroops / 10), v.corridorId), v.corridorId) +
        '</span></li>';
    }).join('');
    return checked;
  }
  $('corridorSelect').addEventListener('change', function () {
    var c = X.corridorById($('corridorSelect').value);
    if (c) { form.elements.from.value = c.from; form.elements.to.value = c.to; }
    renderPreview();
  });
  form.addEventListener('input', renderPreview);
  form.addEventListener('change', renderPreview);

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (busy) return;
    submitAttempted = true;
    var checked = renderPreview();
    if (!checked.ok) {
      $('createStatus').textContent = 'Check the highlighted fields, then lock again.';
      $('createStatus').className = 'status-line error';
      return;
    }
    var picked = F.driverById(selectedDriverId);
    var fromBoard = picked && picked.name === checked.value.driverName;
    var trip = Object.assign({}, checked.value, {
      localId: uid(), status: 'open', flowState: 'open', settled: [],
      createdAt: new Date().toISOString(), sealConfirmed: false,
      assignment: { status: 'none', driverName: checked.value.driverName },
      funding: null,
      onchainTripId: null, createTx: null, cancelTx: null, readBack: null, error: null
    });
    trip = F.inviteDriver(trip,
      fromBoard ? picked : { id: null, name: checked.value.driverName },
      { source: fromBoard ? 'board' : 'code' });
    trip.activity = [];
    logActivity(trip, 'invited', {});
    persist(trip);
    statusLine('createStatus', 'Trip created. ' + trip.driverName + ' is invited' +
      (fromBoard ? ' from the driver board. ' : ' by trip code. ') +
      'The fare locks only after the driver accepts. Switch to the driver inbox below to respond.');
    openWorkspace(trip, true);
    renderInbox();
  });

  /* ---------- Stellar wiring (same patterns as the showcase) ---------- */
  function loadSdk() {
    if (window.StellarSdk) return Promise.resolve(window.StellarSdk);
    var sources = [
      'vendor/stellar-sdk-minimal.min.js',
      'https://cdn.jsdelivr.net/npm/@stellar/stellar-sdk@14.6.1/dist/stellar-sdk-minimal.min.js'
    ];
    return new Promise(function (resolve, reject) {
      (function tryNext(i) {
        if (i >= sources.length) return reject(new Error('Stellar SDK failed to load'));
        var s = document.createElement('script');
        s.src = sources[i];
        s.onload = function () { window.StellarSdk ? resolve(window.StellarSdk) : tryNext(i + 1); };
        s.onerror = function () { tryNext(i + 1); };
        document.head.appendChild(s);
      })(0);
    });
  }
  function withTimeout(promise, ms, label) {
    return Promise.race([promise, new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error(label + ' timed out')); }, ms);
    })]);
  }
  function fundFromFriendbot(addr) {
    return withTimeout(fetch(W.FRIENDBOT_URL + '/?addr=' + encodeURIComponent(addr)), 30000, 'friendbot')
      .then(function (r) { if (!r.ok) throw new Error('friendbot returned ' + r.status); return r.json(); });
  }
  function submitTx(sdk, server, tx, signer) {
    return server.prepareTransaction(tx).then(function (prepared) {
      prepared.sign(signer);
      return server.sendTransaction(prepared);
    }).then(function (sent) {
      if (sent.status === 'ERROR') throw new Error('transaction rejected by RPC');
      var tries = 0;
      function poll() {
        return server.getTransaction(sent.hash).then(function (res) {
          if (res.status === 'SUCCESS') return { hash: sent.hash, res: res };
          if (res.status === 'FAILED') throw new Error('transaction failed on-chain');
          if (++tries > 30) throw new Error('confirmation timed out');
          return new Promise(function (r) { setTimeout(r, 2000); }).then(poll);
        });
      }
      return poll();
    });
  }
  function invoke(sdk, server, method, args, signer) {
    return server.getAccount(signer.publicKey()).then(function (account) {
      var contract = new sdk.Contract(W.CONTRACT_ID);
      var tx = new sdk.TransactionBuilder(account, {
        fee: sdk.BASE_FEE, networkPassphrase: sdk.Networks.TESTNET
      }).addOperation(contract.call(method, ...args)).setTimeout(120).build();
      return submitTx(sdk, server, tx, signer);
    }).then(function (out) {
      return { hash: out.hash, value: out.res.returnValue ? sdk.scValToNative(out.res.returnValue) : null };
    });
  }
  // Classic ops (changeTrust, path payment) submit via Horizon; Soroban RPC
  // prepareTransaction rejects them as unsupported operation types.
  function classicTx(sdk, ops, signer) {
    var server = new sdk.rpc.Server(W.RPC_URL);
    return server.getAccount(signer.publicKey()).then(function (account) {
      var b = new sdk.TransactionBuilder(account, {
        fee: sdk.BASE_FEE, networkPassphrase: sdk.Networks.TESTNET
      });
      ops.forEach(function (op) { b.addOperation(op); });
      var tx = b.setTimeout(120).build();
      tx.sign(signer);
      return fetch(W.HORIZON_URL + '/transactions', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'tx=' + encodeURIComponent(tx.toEnvelope().toXDR('base64'))
      });
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok) throw new Error('Horizon rejected transaction (' + r.status + ')');
        return { hash: j.hash };
      });
    });
  }
  function bytesToHex(bytes) {
    return Array.prototype.map.call(bytes, function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }
  function setBusy(on) {
    busy = on;
    $('createBtn').disabled = on;
    renderWorkspaceButtons();
    if (active) renderBorder(active);
  }
  function statusLine(id, text, isError) {
    var el = $(id);
    el.textContent = text || '';
    el.className = 'status-line' + (isError ? ' error' : '');
  }

  function lockTrip(trip) {
    if (busy) return;
    if (trip.flowState !== 'accepted' && trip.flowState !== 'draft') {
      statusLine('fundingStatus', 'The driver must accept before escrow can be funded.', true);
      return;
    }
    if (!F.canAfford(wallet.traderBalanceNaira, trip.fareNaira)) {
      statusLine('fundingStatus', 'Insufficient wallet balance. Top up ' +
        naira(F.shortfall(wallet.traderBalanceNaira, trip.fareNaira)) + ' more, then confirm.', true);
      openWorkspace(trip, false);
      return;
    }
    setBusy(true);
    statusLine('fundingStatus', 'Making throwaway testnet keys in your browser...');
    loadSdk().then(function (sdk) {
      var server = new sdk.rpc.Server(W.RPC_URL);
      var trader = sdk.Keypair.random();
      var driver = sdk.Keypair.random();
      var logger = sdk.Keypair.random();
      var border = sdk.Keypair.random(); // border authority simulator, labelled
      trip.traderAddr = trader.publicKey();
      trip.driverAddr = driver.publicKey();
      trip.loggerPubkeyHex = bytesToHex(logger.rawPublicKey());
      trip.borderPubkeyHex = bytesToHex(border.rawPublicKey());
      trip.contractId = W.CONTRACT_ID;
      // Throwaway testnet secrets, kept only in this browser so the trip can
      // settle, cancel and reopen here. Never real keys, never in the code.
      trip.secrets = { trader: trader.secret(), driver: driver.secret(),
        logger: logger.secret(), border: border.secret() };
      persist(trip);
      var usdc = new sdk.Asset('USDC', W.USDC_ISSUER);
      var usdcAmount = (trip.totalStroops / 10000000).toFixed(7);
      statusLine('fundingStatus', 'Funding throwaway keys from friendbot...');
      return Promise.all([fundFromFriendbot(trader.publicKey()), fundFromFriendbot(driver.publicKey())])
        .then(function () {
          statusLine('fundingStatus', 'Opening USDC trustlines for trader and driver...');
          return classicTx(sdk, [sdk.Operation.changeTrust({ asset: usdc })], trader)
            .then(function (t) {
              trip.trustlineTraderTx = t.hash;
              return classicTx(sdk, [sdk.Operation.changeTrust({ asset: usdc })], driver);
            }).then(function (t) { trip.trustlineDriverTx = t.hash; });
        })
        .then(function () {
          statusLine('fundingStatus', 'Buying ' + W.formatUsdc(trip.totalStroops) +
            ' testnet USDC with testnet XLM by path payment (simulated anchor leg)...');
          var url = W.HORIZON_URL + '/paths/strict-receive?destination_asset_type=credit_alphanum4' +
            '&destination_asset_code=USDC&destination_asset_issuer=' + W.USDC_ISSUER +
            '&destination_amount=' + usdcAmount + '&source_assets=native';
          return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
            var rec = j && j._embedded && j._embedded.records[0];
            if (!rec) throw new Error('no testnet USDC path liquidity right now');
            var sendMax = (Number(rec.source_amount) * 1.05).toFixed(7);
            return classicTx(sdk, [sdk.Operation.pathPaymentStrictReceive({
              sendAsset: sdk.Asset.native(), sendMax: sendMax,
              destination: trader.publicKey(), destAsset: usdc, destAmount: usdcAmount,
              path: (rec.path || []).map(function (p) {
                return p.asset_type === 'native' ? sdk.Asset.native()
                  : new sdk.Asset(p.asset_code, p.asset_issuer);
              })
            })], trader);
          }).then(function (buy) { trip.buyUsdcTx = buy.hash; });
        })
        .then(function () {
          statusLine('fundingStatus', 'Locking ' + W.formatUsdc(trip.totalStroops) +
            ' in the contract and sealing logger ' +
            P.loggerFingerprint(trip.loggerPubkeyHex) + '...');
          var addr = function (a) { return sdk.Address.fromString(a).toScVal(); };
          return invoke(sdk, server, 'create_trip', [
            addr(trader.publicKey()),
            addr(driver.publicKey()),
            sdk.xdr.ScVal.scvBytes(logger.rawPublicKey()),
            addr(W.USDC_SAC),
            sdk.nativeToScVal(BigInt(trip.totalStroops), { type: 'i128' }),
            sdk.nativeToScVal(trip.hours, { type: 'u32' }),
            sdk.nativeToScVal(trip.thresholdCx10, { type: 'i32' }),
            sdk.nativeToScVal(trip.graceBps, { type: 'u32' }),
            sdk.xdr.ScVal.scvBytes(border.rawPublicKey()),
            sdk.nativeToScVal(720, { type: 'u32' })
          ], trader);
        })
        .then(function (create) {
          trip.onchainTripId = Number(create.value);
          trip.createTx = create.hash;
          trip.error = null;
          trip.lastReadingAt = Date.now();
          var debit = F.debitForLock(wallet, trip.fareNaira,
            { tripLocalId: trip.localId, at: new Date().toISOString() });
          wallet = debit.wallet; saveWallet();
          trip.funding = { fareNaira: debit.quote.fareNaira, feeNaira: debit.quote.feeNaira,
            totalDebitNaira: debit.quote.totalDebitNaira, status: 'funded',
            fundedAt: new Date().toISOString() };
          trip = F.markAssigned(trip);
          logActivity(trip, 'funded', { tx: create.hash });
          persist(trip);
          statusLine('fundingStatus', 'Escrow funded. Trip #' + trip.onchainTripId +
            ' is live on Stellar testnet and ' + trip.driverName + ' is assigned. ' +
            'Confirm the logger seal at loading to start.');
          openWorkspace(trip, true);
        });
    }).catch(function (err) {
      trip = F.markFundingFailed(trip);
      trip.error = String(err && err.message || err).slice(0, 160);
      persist(trip);
      statusLine('fundingStatus', 'Funding failed (' + trip.error + '). ' +
        'Your wallet was not charged and no hashes were invented. Retry when the network is back.', true);
      openWorkspace(trip, true);
    }).then(function () { setBusy(false); });
  }

  function withKeys(trip) {
    return loadSdk().then(function (sdk) {
      return {
        sdk: sdk,
        server: new sdk.rpc.Server(W.RPC_URL),
        trader: sdk.Keypair.fromSecret(trip.secrets.trader),
        driver: trip.secrets.driver ? sdk.Keypair.fromSecret(trip.secrets.driver) : null,
        logger: sdk.Keypair.fromSecret(trip.secrets.logger),
        border: trip.secrets.border ? sdk.Keypair.fromSecret(trip.secrets.border) : null
      };
    });
  }

  function submitHour() {
    var trip = active;
    if (!trip || busy || trip.readOnly || !trip.secrets) return Promise.resolve(false);
    if (trip.disputeOpen) {
      statusLine('loggerStatus', 'Dispute open: settlement is paused on-chain until the trader resolves it.', true);
      return Promise.resolve(false);
    }
    if (!F.canStart(trip)) {
      statusLine('loggerStatus', F.startBlockers(trip)[0] || 'Trip cannot start yet.', true);
      return Promise.resolve(false);
    }
    var hour = trip.settled.length;
    if (hour >= trip.hours) return Promise.resolve(false);
    setBusy(true);
    var readings = P.readingsForHour({ cooling: cooling, thresholdC: trip.thresholdC, hour: hour });
    renderTemp(readings[readings.length - 1].tempC);
    statusLine('loggerStatus', 'Signing hour ' + (hour + 1) + ' batch with the sealed logger key and settling on testnet...');
    return withKeys(trip).then(function (ctx) {
      var sdk = ctx.sdk;
      var contractReadings = W.toContractReadings(readings);
      var batch = { tripId: String(trip.onchainTripId), hour: hour, seq: hour, readings: contractReadings };
      var signature = ctx.logger.sign(new TextEncoder().encode(W.canonicalBatch(batch)));
      var dwell = dwellNextHour ? 60 : 0;
      var borderSig = dwell > 0 && ctx.border
        ? ctx.border.sign(new TextEncoder().encode(
            W.dwellCanonical(trip.onchainTripId, hour, dwell)))
        : new Uint8Array(64);
      var readingVal = function (r) {
        return sdk.xdr.ScVal.scvMap([
          new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol('minutes'), val: sdk.nativeToScVal(r.minutes, { type: 'u32' }) }),
          new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol('temp_c_x10'), val: sdk.nativeToScVal(r.tempCx10, { type: 'i32' }) })
        ]);
      };
      return invoke(sdk, ctx.server, 'submit_readings', [
        sdk.nativeToScVal(BigInt(trip.onchainTripId), { type: 'u64' }),
        sdk.nativeToScVal(hour, { type: 'u32' }),
        sdk.nativeToScVal(BigInt(batch.seq), { type: 'u64' }),
        sdk.xdr.ScVal.scvVec(contractReadings.map(readingVal)),
        sdk.xdr.ScVal.scvBytes(signature),
        sdk.nativeToScVal(dwell, { type: 'u32' }),
        sdk.xdr.ScVal.scvBytes(borderSig)
      ], ctx.trader);
    }).then(function (out) {
      var paid = Number(out.value[0]);
      var refunded = Number(out.value[1]);
      trip.settled.push({
        hour: hour,
        verdict: refunded === 0 ? 'cold' : (paid === 0 ? 'warm' : 'partial'),
        tx: out.hash, driverPaidStroops: paid, traderRefundedStroops: refunded,
        cooling: cooling, readings: readings, dwellMinutes: dwellNextHour ? 60 : 0,
        at: new Date().toISOString()
      });
      trip.lastReadingAt = Date.now();
      if (dwellNextHour) logActivity(trip, 'dwell', { hour: hour, tx: out.hash });
      logActivity(trip, refunded > 0 && paid === 0 ? 'warm-refund' : 'hour-settled',
        { hour: hour, tx: out.hash });
      dwellNextHour = false;
      if (trip.settled.length >= trip.hours) {
        trip = F.transition(trip, 'settled');
        trip.settledAt = new Date().toISOString();
        logActivity(trip, 'completed', {});
      } else if (trip.flowState === 'assigned') {
        trip = F.transition(trip, 'in-transit');
      }
      persist(trip);
      statusLine('loggerStatus', 'Hour ' + (hour + 1) + ' settled on testnet: driver +' +
        W.formatUsdc(paid) + ' (' + cedisFor(trip, paid) + '), trader refunded ' +
        W.formatUsdc(refunded) + '.');
      openWorkspace(trip, false);
      if (trip.status === 'settled') return readBack(trip).then(function () { return true; });
      return true;
    }).catch(function (err) {
      statusLine('loggerStatus', 'Hour ' + (hour + 1) + ' did not settle (' +
        String(err && err.message || err).slice(0, 140) + '). Nothing was recorded locally. Try again.', true);
      return false;
    }).then(function (ok) { setBusy(false); return ok; });
  }

  function readBack(trip) {
    if (trip.onchainTripId == null || !trip.traderAddr) return Promise.resolve();
    return loadSdk().then(function (sdk) {
      var server = new sdk.rpc.Server(W.RPC_URL);
      return server.getAccount(trip.traderAddr).then(function (account) {
        var contract = new sdk.Contract(trip.contractId || W.CONTRACT_ID);
        var tx = new sdk.TransactionBuilder(account, {
          fee: sdk.BASE_FEE, networkPassphrase: sdk.Networks.TESTNET
        }).addOperation(contract.call('get_trip', sdk.nativeToScVal(BigInt(trip.onchainTripId), { type: 'u64' })))
          .setTimeout(60).build();
        return server.simulateTransaction(tx);
      }).then(function (sim) {
        if (!sim.result || !sim.result.retval) return;
        var v = sdk.scValToNative(sim.result.retval);
        trip.readBack = {
          status: String(Array.isArray(v.status) ? v.status[0] : v.status),
          driverPaidStroops: Number(v.driver_paid),
          traderRefundedStroops: Number(v.trader_refunded),
          settledHours: Number(v.settled_hours),
          dwellUsedMinutes: v.dwell_used_minutes != null ? Number(v.dwell_used_minutes) : null,
          disputeState: v.dispute_state ? String(Array.isArray(v.dispute_state) ? v.dispute_state[0] : v.dispute_state) : null,
          lastActivityTimestamp: v.last_activity_timestamp != null ? Number(v.last_activity_timestamp) : null,
          expectedEnd: v.expected_end != null ? Number(v.expected_end) : null,
          disputeOpenedAt: v.dispute_opened_at ? Number(v.dispute_opened_at) : null,
          settledReason: v.settled_reason
            ? String(Array.isArray(v.settled_reason) ? v.settled_reason[0] : v.settled_reason) : null,
          cancelProposedBy: v.cancel_proposed_by || null
        };
        if (trip.readBack.expectedEnd) {
          trip.expectedEndAt = new Date(trip.readBack.expectedEnd * 1000).toISOString();
        }
        if (trip.readBack.disputeOpenedAt) {
          trip.disputeOpenedAt = new Date(trip.readBack.disputeOpenedAt * 1000).toISOString();
        }
        if (trip.readBack.settledReason && trip.readBack.settledReason !== 'None') {
          trip.exitReason = trip.readBack.settledReason;
        }
        if (trip.readBack.cancelProposedBy) {
          trip.cancelProposedBy = trip.readBack.cancelProposedBy === trip.traderAddr
            ? 'trader' : 'driver';
        }
        if (trip.readBack.disputeState) trip.disputeOpen = trip.readBack.disputeState === 'Open';
        persist(trip);
        openWorkspace(trip, false);
      });
    }).catch(function () { /* hashes already stand; read-back is extra proof */ });
  }

  function cancelTrip() {
    var trip = active;
    if (!trip || busy || trip.readOnly) return;
    if (['open', 'invited', 'accepted', 'draft'].indexOf(trip.flowState) !== -1 &&
        trip.settled.length === 0) {
      trip = F.transition(trip, 'cancelled');
      persist(trip);
      statusLine('wsStatus', 'Trip cancelled before funding. No money moved.');
      openWorkspace(trip, false); renderInbox();
      return;
    }
    if (!trip.secrets) return;
    if (trip.flowState !== 'assigned' || trip.settled.length > 0) return;
    setBusy(true);
    statusLine('wsStatus', 'Cancelling before start on testnet. The full lock returns to the trader key...');
    withKeys(trip).then(function (ctx) {
      return invoke(ctx.sdk, ctx.server, 'cancel_before_start', [
        ctx.sdk.nativeToScVal(BigInt(trip.onchainTripId), { type: 'u64' })
      ], ctx.trader);
    }).then(function (out) {
      trip.cancelTx = out.hash;
      trip = F.transition(trip, 'cancelled');
      wallet = F.refundLock(wallet, trip.fareNaira,
        { tripLocalId: trip.localId, at: new Date().toISOString() });
      saveWallet();
      persist(trip);
      logActivity(trip, 'cancelled', { tx: out.hash });
      statusLine('wsStatus', 'Cancelled. ' + W.formatUsdc(trip.totalStroops) + ' testnet USDC returned to the trader.');
      openWorkspace(trip, false);
      return readBack(trip);
    }).catch(function (err) {
      statusLine('wsStatus', 'Cancel did not go through (' +
        String(err && err.message || err).slice(0, 140) + '). The trip is still locked.', true);
    }).then(function () { setBusy(false); });
  }

  /* ---------- workspace rendering ---------- */
  function txLink(hash) {
    return '<a href="' + W.explorerTxUrl(hash) + '" target="_blank" rel="noopener">' + W.shortHash(hash) + '</a>';
  }
  function metaRow(label, valueHtml) {
    return '<div><dt>' + label + '</dt><dd>' + valueHtml + '</dd></div>';
  }
  function renderTemp(tempC) {
    $('tempValue').textContent = tempC.toFixed(1) + '°C';
    var angle = -55 + Math.max(0, Math.min(1, (tempC + 5) / 25)) * 110;
    $('tempNeedle').style.transform = 'translateX(-50%) rotate(' + angle + 'deg)';
    $('tempLabel').textContent = 'crate temperature, cooling ' + (cooling ? 'on' : 'OFF');
  }
  function renderWorkspaceButtons() {
    if (!active) return;
    var trip = active;
    var canSettle = !busy && !trip.readOnly && !!trip.secrets && F.canStart(trip);
    $('submitHourBtn').disabled = !canSettle;
    $('submitHourBtn').textContent = trip.settled.length >= trip.hours
      ? 'All hours settled' : 'Submit hour ' + (trip.settled.length + 1) + ' of ' + trip.hours;
    $('runRestBtn').disabled = !canSettle;
    $('coolingBtn').disabled = busy || trip.status === 'settled' || trip.status === 'cancelled';
    $('cancelBtn').hidden = !(!trip.readOnly && trip.settled.length === 0 &&
      ['open', 'invited', 'accepted', 'draft', 'assigned'].indexOf(trip.flowState) !== -1);
    $('cancelBtn').textContent = trip.flowState === 'assigned'
      ? 'Cancel before start, refund escrow' : 'Cancel trip';
    $('cancelBtn').disabled = busy;
    $('retryBtn').hidden = !(trip.flowState === 'draft' && !trip.readOnly);
    $('retryBtn').textContent = 'Retry funding escrow';
    $('retryBtn').disabled = busy;
    $('sealBtn').hidden = !(trip.flowState === 'assigned' && !trip.sealConfirmed && !trip.readOnly);
    $('sealBtn').disabled = busy;
    var view = F.driverAvailable(wallet, trips, trip.driverName);
    $('withdrawBtn').hidden = !(view.availableStroops > 0 && !trip.readOnly);
    $('withdrawBtn').disabled = busy;
  }

  function openWorkspace(trip, scroll) {
    active = trip;
    var totals = P.tripTotals(trip);
    if (trip.readOnly && trip.readBack) {
      totals.driverPaidStroops = trip.readBack.driverPaidStroops;
      totals.traderRefundedStroops = trip.readBack.traderRefundedStroops;
      totals.lockedStroops = Math.max(0, trip.totalStroops - totals.driverPaidStroops - totals.traderRefundedStroops);
      totals.settledHours = trip.readBack.settledHours;
    }
    $('workspace').hidden = false;
    $('wsKicker').textContent = trip.onchainTripId != null
      ? 'Stellar testnet trip #' + trip.onchainTripId : 'Not funded yet, no money locked';
    $('wsTitle').textContent = trip.from + ' to ' + trip.to;
    $('wsSub').textContent = trip.cargo + ' · Trader ' + trip.traderName + ' · Driver ' + trip.driverName +
      ' · limit ' + trip.thresholdC + '°C · ' + trip.graceMinutes + ' warm minutes of grace per hour';
    var badge = $('wsBadge');
    badge.textContent = trip.readOnly ? 'Read-only invitation' :
      trip.flowState === 'open' ? 'On the board, needs a driver' :
      trip.flowState === 'invited' ? 'Invited, waiting for driver' :
      trip.flowState === 'accepted' ? 'Accepted, fund the escrow' :
      trip.flowState === 'draft' ? 'Funding failed, retry' :
      trip.flowState === 'assigned' ? (trip.sealConfirmed ? 'Assigned, ready to move' : 'Assigned, seal the logger') :
      trip.flowState === 'in-transit' ? 'In transit, settling hourly' :
      trip.flowState === 'settled' ? 'Settled' : 'Cancelled';
    badge.className = 'proof-badge' + (['draft', 'cancelled', 'open'].indexOf(trip.flowState) !== -1 ? ' warn' : '');
    $('wsFrom').textContent = trip.from;
    $('wsTo').textContent = trip.to;
    $('wsTruck').style.left = (totals.settledHours / trip.hours * 100) + '%';
    $('wsLockedLabel').textContent = trip.onchainTripId == null ? 'Fare to lock' : 'Still locked';
    $('wsLocked').textContent = trip.onchainTripId == null ? naira(trip.fareNaira)
      : naira(P.stroopsToNaira(totals.lockedStroops, trip.fareNaira, trip.totalStroops));
    $('wsEarnedLabel').textContent = trip.driverName + ' earned';
    $('wsEarned').textContent = cedisFor(trip, totals.driverPaidStroops) || naira(P.stroopsToNaira(totals.driverPaidStroops, trip.fareNaira, trip.totalStroops));
    $('wsRefunded').textContent = naira(P.stroopsToNaira(totals.traderRefundedStroops, trip.fareNaira, trip.totalStroops));

    var preview = P.previewSlices(trip);
    $('wsSlices').innerHTML = preview.map(function (s, i) {
      var row = trip.settled[i];
      var cls = row ? row.verdict : (i === trip.settled.length && trip.onchainTripId != null ? 'live' : '');
      var verdict = row
        ? (row.verdict === 'cold' ? 'paid to driver' : row.verdict === 'warm' ? 'refunded' : 'split')
        : (trip.onchainTripId == null ? 'not locked' : 'locked');
      return '<li class="slice ' + cls + '"><span class="hr">HOUR ' + (i + 1) + '</span>' +
        '<span class="amt">' + naira(s.naira) + '</span>' +
        '<span class="verdict">' + verdict + '</span></li>';
    }).join('');

    var seal = trip.loggerPubkeyHex ? P.loggerFingerprint(trip.loggerPubkeyHex) : 'seals at locking';
    $('driverMeta').innerHTML =
      metaRow(trip.onchainTripId == null ? 'Fare to lock' : 'Locked fare', naira(trip.fareNaira) + ' (' + W.formatUsdc(trip.totalStroops) + ' testnet)') +
      metaRow('Route', esc(trip.from) + ' to ' + esc(trip.to)) +
      metaRow('Hours', trip.hours + ' · ' + totals.settledHours + ' settled') +
      metaRow('Temperature limit', trip.thresholdC + '°C') +
      metaRow('Sealed logger ID', esc(seal)) +
      metaRow('Earned so far', W.formatUsdc(totals.driverPaidStroops) + ' testnet');
    $('wsCode').value = P.encodeTripCode(trip);

    var contractId = trip.contractId || W.CONTRACT_ID;
    var rows = metaRow('Contract',
      '<a href="' + W.explorerContractUrl(contractId) + '" target="_blank" rel="noopener">' +
      W.shortAddr(contractId) + '</a>') +
      metaRow('Escrow asset', 'Circle USDC on Stellar testnet, issuer ' + W.shortAddr(W.USDC_ISSUER) +
        ' (no financial value)');
    if (trip.onchainTripId != null) rows += metaRow('Trip', '#' + trip.onchainTripId);
    if (trip.buyUsdcTx) rows += metaRow('Buy USDC tx', txLink(trip.buyUsdcTx));
    if (trip.createTx) rows += metaRow('Lock tx', txLink(trip.createTx));
    if (trip.cancelTx) rows += metaRow('Cancel tx', txLink(trip.cancelTx));
    if (trip.exitTx) rows += metaRow('Exit tx (' + esc(trip.exitReason || 'exit') + ')', txLink(trip.exitTx));
    if (trip.traderAddr) rows += metaRow('Trader key',
      '<a href="' + W.explorerAccountUrl(trip.traderAddr) + '" target="_blank" rel="noopener">' +
      W.shortAddr(trip.traderAddr) + '</a> (throwaway)');
    if (trip.driverAddr) rows += metaRow('Driver key',
      '<a href="' + W.explorerAccountUrl(trip.driverAddr) + '" target="_blank" rel="noopener">' +
      W.shortAddr(trip.driverAddr) + '</a> (throwaway)');
    rows += metaRow('Logger seal', esc(seal));
    $('proofMeta').innerHTML = rows;
    $('proofBadge').textContent = trip.onchainTripId == null ? 'No lock yet' :
      trip.flowState === 'settled' ? 'Settled on testnet' : 'Stellar testnet';
    $('proofBadge').className = 'proof-badge' + (trip.onchainTripId == null ? ' warn' : '');
    $('proofHours').innerHTML = preview.map(function (s, i) {
      var row = trip.settled[i];
      var right = row
        ? '<span class="ph-what">driver +' + W.formatUsdc(row.driverPaidStroops) +
          ' · refund ' + W.formatUsdc(row.traderRefundedStroops) + '</span>' + txLink(row.tx)
        : '<span class="ph-waiting">' + (trip.onchainTripId == null ? 'not locked' : 'waiting') + '</span>';
      return '<li class="proof-hour ' + (row ? 'confirmed' : '') + '"><span class="ph-hr">HOUR ' +
        (i + 1) + '</span>' + right + '</li>';
    }).join('');
    if (trip.readBack) {
      $('readBack').hidden = false;
      $('readBack').textContent = 'Contract read-back (get_trip): status ' + trip.readBack.status +
        ', driver paid ' + W.formatUsdc(trip.readBack.driverPaidStroops) +
        ', trader refunded ' + W.formatUsdc(trip.readBack.traderRefundedStroops) +
        ', ' + trip.readBack.settledHours + ' of ' + trip.hours + ' hours settled' +
        (trip.readBack.dwellUsedMinutes != null ? ', border dwell used ' + trip.readBack.dwellUsedMinutes + ' minutes' : '') +
        (trip.readBack.disputeState ? ', dispute ' + trip.readBack.disputeState.toLowerCase() : '') + '.';
    } else $('readBack').hidden = true;

    var done = trip.status === 'settled' || trip.status === 'cancelled';
    $('receipt').hidden = !done;
    if (done) {
      var rows2 = (trip.settled || []).map(function (r) {
        return { hour: r.hour, verdict: r.verdict, dwell: (r.dwellMinutes || 0) > 0, tx: r.tx,
          driverUsdcMicro: Math.round(r.driverPaidStroops / 10),
          refundUsdcMicro: Math.round(r.traderRefundedStroops / 10) };
      });
      var tripForReceipt = Object.assign({}, trip, { settledAt: trip.settledAt || null });
      try {
        $('receiptText').textContent = X.traderReceipt(tripForReceipt, quoteFor(trip), rows2);
        $('driverReceiptText').textContent = X.driverReceipt(tripForReceipt, quoteFor(trip), rows2);
      } catch (e) {
        $('receiptText').textContent = P.receiptText(trip);
        $('driverReceiptText').textContent = P.receiptText(trip);
      }
    }
    if (trip.flowState === 'draft' && trip.error) {
      statusLine('wsStatus', 'Last funding attempt failed (' + trip.error +
        '). Wallet not charged. Retry funding makes fresh throwaway keys.', true);
    } else if (trip.readOnly) {
      statusLine('wsStatus', 'Read-only invitation: these terms came from the trip code. Accepting and settling happen on the creating device until a backend exists.');
    } else {
      var blockers = F.startBlockers(trip);
      statusLine('wsStatus', blockers[0] || 'Trip is running. Each signed hour settles on testnet.');
    }
    renderStepper(trip);
    renderActivity(trip);
    renderBorder(trip);
    renderAssignment(trip);
    renderFunding(trip);
    renderDriverPayout(trip);
    renderSeal(trip);
    renderTemp(cooling ? trip.thresholdC - 2 : trip.thresholdC + 12);
    renderWorkspaceButtons();
    if (scroll) $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

    /* ---------- driver board, assignment, funding, payout ---------- */
  function driverCard(d, actionLabel) {
    var fare = naira(d.fareMinNaira) + ' to ' + naira(d.fareMaxNaira);
    return '<article class="driver-card' + (d.available ? '' : ' unavailable') + '">' +
      '<div class="driver-head"><h3>' + esc(d.name) + '</h3>' +
      '<span class="status-chip ' + (d.available ? 'settled' : 'cancelled') + '">' +
      (d.available ? 'available' : 'on a trip') + '</span></div>' +
      '<p class="driver-route">' + esc(d.route) + ' · base ' + esc(d.base) + '</p>' +
      '<p class="form-note">' + esc(d.vehicle) + ' · ' +
      (d.loggerEquipped ? 'carries a logger' : 'ChillPay seals a logger at loading') + '</p>' +
      '<div class="driver-stats">' +
      '<span><strong>' + Math.round(d.coldRate * 100) + '%</strong> cold hours</span>' +
      '<span><strong>' + d.rating.toFixed(1) + '</strong> rating</span>' +
      '<span><strong>' + d.trips + '</strong> trips</span></div>' +
      '<p class="driver-fare">Usual fare ' + fare + '</p>' +
      '<button type="button" class="btn ' + (d.available ? 'btn-primary' : 'btn-ghost') +
      '" data-invite-driver="' + esc(d.id) + '"' + (d.available ? '' : ' disabled') + '>' +
      esc(actionLabel) + '</button>' +
      '<p class="demo-tag">Demo driver, seeded for testing</p></article>';
  }
  function renderBoard() {
    $('driverBoard').innerHTML = F.rankedDrivers().map(function (d) {
      return driverCard(d, selectedDriverId === d.id ? 'Selected for next trip' : 'Invite ' + d.name);
    }).join('');
    Array.prototype.forEach.call($('driverBoard').querySelectorAll('[data-invite-driver]'), function (btn) {
      btn.addEventListener('click', function () {
        var d = F.driverById(btn.getAttribute('data-invite-driver'));
        if (!d) return;
        selectedDriverId = d.id;
        form.elements.driverName.value = d.name;
        renderPreview(); renderBoard();
        showView('new');
        statusLine('createStatus', d.name + ' selected from the board. Create the trip to send the invitation.');
      });
    });
  }
  function renderDriverChoice(v) {
    var picked = F.driverById(selectedDriverId);
    var fromBoard = picked && picked.name === v.driverName;
    $('driverChoice').innerHTML = fromBoard
      ? '<strong>Driver:</strong> ' + esc(picked.name) + ' from the board · ' +
        Math.round(picked.coldRate * 100) + '% cold hours · ' + esc(picked.vehicle) +
        '. <button type="button" class="link-btn" id="changeDriverBtn">Change driver</button>'
      : '<strong>Driver:</strong> ' + esc(v.driverName) + ', your own driver. They get a trip ' +
        'code to view the terms read-only; accepting happens on this device until a backend exists. ' +
        '<button type="button" class="link-btn" id="changeDriverBtn">Pick from the board</button>';
    $('changeDriverBtn').addEventListener('click', function () { showView('drivers'); });
  }

  function renderStepper(trip) {
    var state = trip.flowState;
    var steps = [
      ['Terms', true],
      ['Driver accepts', ['accepted', 'draft', 'assigned', 'in-transit', 'settled'].indexOf(state) !== -1],
      ['Escrow funded', trip.onchainTripId != null],
      ['Logger sealed', trip.sealConfirmed === true],
      ['Trip runs', state === 'in-transit' || state === 'settled'],
      ['Driver paid', state === 'settled']
    ];
    var current = steps.findIndex(function (s) { return !s[1]; });
    $('wsStepper').innerHTML = steps.map(function (s, i) {
      var cls = s[1] ? 'done' : (i === current && state !== 'cancelled' ? 'current' : '');
      return '<li class="' + cls + '"><span class="step-dot">' + (s[1] ? '✓' : (i + 1)) +
        '</span>' + s[0] + '</li>';
    }).join('');
  }

  function assignmentTerms(trip) {
    return '<dl class="proof-meta">' +
      metaRow('Route', esc(trip.from) + ' to ' + esc(trip.to)) +
      metaRow('Cargo', esc(trip.cargo)) +
      metaRow('Fare', naira(trip.fareNaira) + ' for ' + trip.hours + ' hours') +
      metaRow('Temperature limit', trip.thresholdC + '°C, ' + trip.graceMinutes + ' warm minutes grace') +
      metaRow('Pay rule', 'Cold hour pays ' + naira(trip.fareNaira / trip.hours) +
        '. Warm hour refunds the trader.') +
      '</dl>';
  }
  function renderAssignment(trip) {
    var a = trip.assignment || { status: 'none' };
    var html = '';
    if (trip.flowState === 'open') {
      html = '<p class="form-note">' +
        (a.status === 'rejected' ? esc(a.driverName) + ' rejected this trip. It is back on the board. '
          : a.status === 'expired' ? 'The invitation to ' + esc(a.driverName) + ' expired. It is back on the board. '
          : 'No driver assigned yet. ') +
        'Invite another driver:</p><div class="invite-row">' +
        F.rankedDrivers().filter(function (d) { return d.available; }).map(function (d) {
          return '<button type="button" class="btn btn-ghost" data-reinvite="' + esc(d.id) + '">' +
            'Invite ' + esc(d.name) + ' · ' + Math.round(d.coldRate * 100) + '% cold</button>';
        }).join('') + '</div>';
    } else if (trip.flowState === 'invited') {
      html = '<p><strong>' + esc(trip.driverName) + '</strong> is invited' +
        (a.source === 'board' ? ' from the driver board' : ' by trip code') +
        '. Invitation expires ' + new Date(a.expiresAt).toLocaleTimeString() + '.</p>' +
        assignmentTerms(trip) +
        '<p class="form-note">Driver side, same-device demo: this is what ' + esc(trip.driverName) +
        ' sees. No money is locked until they accept and you fund the escrow.</p>' +
        '<div class="controls">' +
        '<button type="button" class="btn btn-primary" id="acceptBtn">Accept trip</button>' +
        '<button type="button" class="btn btn-danger" id="rejectBtn">Reject</button>' +
        '<button type="button" class="btn btn-ghost" id="expireBtn">Simulate expiry</button></div>';
    } else if (trip.flowState === 'accepted' || trip.flowState === 'draft') {
      html = '<p><strong>' + esc(trip.driverName) + ' accepted.</strong> They are assigned once ' +
        'you fund the escrow, so they can see the locked fare before loading.</p>' +
        assignmentTerms(trip);
    } else if (['assigned', 'in-transit', 'settled'].indexOf(trip.flowState) !== -1) {
      html = '<p><strong>' + esc(trip.driverName) + ' is assigned.</strong> Escrow is funded and ' +
        'the fare is locked in the contract. Logger seal: ' +
        esc(trip.loggerPubkeyHex ? P.loggerFingerprint(trip.loggerPubkeyHex) : 'pending') + '.</p>' +
        assignmentTerms(trip);
    } else {
      html = '<p class="form-note">This trip was cancelled. Assignment history: ' +
        esc(a.status || 'none') + '.</p>';
    }
    $('assignmentBody').innerHTML = html;
    Array.prototype.forEach.call($('assignmentBody').querySelectorAll('[data-reinvite]'), function (btn) {
      btn.addEventListener('click', function () {
        var d = F.driverById(btn.getAttribute('data-reinvite'));
        var next = F.inviteDriver(active, d, { source: 'board' });
        persist(next); renderInbox(); openWorkspace(next, false);
        statusLine('assignmentStatus', d.name + ' invited. Waiting for accept or reject.');
      });
    });
    var accept = $('acceptBtn'), reject = $('rejectBtn'), expire = $('expireBtn');
    if (accept) accept.addEventListener('click', function () { respond(true); });
    if (reject) reject.addEventListener('click', function () { respond(false); });
    if (expire) expire.addEventListener('click', function () {
      var next = F.expireInvite(active, { now: Date.parse(active.assignment.expiresAt) + 1000 });
      logActivity(next, 'expired', {});
      persist(next); renderInbox(); openWorkspace(next, false);
      statusLine('assignmentStatus', 'Invitation expired (simulated clock). Trip is back on the board.');
    });
  }
  function respond(accept) {
    try {
      var next = F.respondToInvite(active, accept, {});
      logActivity(next, accept ? 'accepted' : 'rejected', {});
      persist(next); renderInbox(); openWorkspace(next, false);
      statusLine('assignmentStatus', accept
        ? next.driverName + ' accepted. Now fund the escrow so the locked fare is visible before loading.'
        : next.driverName + ' rejected. Trip is back on the board, invite another driver.');
    } catch (err) {
      statusLine('assignmentStatus', err.message, true);
    }
  }

  function renderInbox() {
    var invited = trips.filter(function (t) { return t.flowState === 'invited'; });
    $('inboxList').innerHTML = invited.length ? invited.map(function (trip) {
      return '<article class="inbox-item"><div><strong>' + esc(trip.traderName) + '</strong> invites ' +
        '<strong>' + esc(trip.driverName) + '</strong>: ' + esc(trip.from) + ' to ' + esc(trip.to) +
        ', ' + esc(trip.cargo) + ', ' + naira(trip.fareNaira) + ' for ' + trip.hours +
        ' hours, limit ' + trip.thresholdC + '°C.</div>' +
        '<button type="button" class="btn btn-primary" data-inbox-open="' + esc(trip.localId) +
        '">Read terms, accept or reject</button></article>';
    }).join('') : '<p class="form-note">No invitations waiting on this device.</p>';
    Array.prototype.forEach.call($('inboxList').querySelectorAll('[data-inbox-open]'), function (btn) {
      btn.addEventListener('click', function () {
        var trip = trips.filter(function (t) { return t.localId === btn.getAttribute('data-inbox-open'); })[0];
        if (trip) openWorkspace(trip, true);
      });
    });
  }

  function moneyPath(trip) {
    return '<ol class="money-path">' +
      '<li><span>Your wallet</span><strong>' + naira(wallet.traderBalanceNaira) + '</strong></li>' +
      '<li class="arrow" aria-hidden="true">→</li>' +
      '<li><span>Contract escrow</span><strong>' +
      (trip.onchainTripId != null ? naira(trip.fareNaira) + ' locked' : 'not funded') + '</strong></li>' +
      '<li class="arrow" aria-hidden="true">→</li>' +
      '<li><span>Hourly slices</span><strong>cold pays driver, warm refunds you</strong></li></ol>';
  }
  function renderFunding(trip) {
    var quote = F.fundingQuote(trip.fareNaira);
    var html = moneyPath(trip);
    if (trip.onchainTripId != null) {
      html += '<dl class="proof-meta">' +
        metaRow('Fare locked', naira(trip.fareNaira) + ' (' + W.formatUsdc(trip.totalStroops) + ' testnet)') +
        metaRow('Platform fee', naira(quote.feeNaira) + ' simulated, refunded on cancel before start') +
        metaRow('Total debited', naira(quote.totalDebitNaira)) +
        metaRow('Lock tx', trip.createTx ? txLink(trip.createTx) : 'pending') + '</dl>' +
        '<p class="form-note">Funding receipt: wallet debited ' + naira(quote.totalDebitNaira) +
        ', escrow holds Circle testnet USDC, slices settle from there. Anchor legs simulated, no partnership yet.</p>';
    } else if (trip.flowState === 'accepted' || trip.flowState === 'draft') {
      var short = F.shortfall(wallet.traderBalanceNaira, trip.fareNaira);
      html += '<dl class="proof-meta">' +
        metaRow('Fare to escrow', naira(quote.fareNaira)) +
        metaRow('Platform fee 1.5%', naira(quote.feeNaira) + ' simulated') +
        metaRow('Total debit', naira(quote.totalDebitNaira)) +
        metaRow('Wallet balance', naira(wallet.traderBalanceNaira)) + '</dl>';
      if (short > 0) {
        html += '<p class="insufficient">Insufficient balance. Top up ' + naira(short) +
          ' more to fund this escrow.</p><div class="controls">' +
          '<button type="button" class="btn btn-primary" id="fundTopupBtn">Top up ' +
          naira(short) + ' (simulated anchor)</button></div>';
      } else {
        html += '<div class="controls"><button type="button" class="btn btn-primary" ' +
          'id="confirmLockBtn">Confirm and lock ' + naira(quote.totalDebitNaira) + '</button></div>' +
          '<p class="form-note">Confirming buys ' + W.formatUsdc(trip.totalStroops) +
          ' testnet USDC by path payment, locks it in the Soroban contract and seals the logger key. ' +
          'Your simulated naira wallet is charged only after the lock confirms.</p>';
      }
    } else {
      html += '<p class="form-note">Escrow funds after the driver accepts. Breakdown will be fare ' +
        naira(quote.fareNaira) + ' plus ' + naira(quote.feeNaira) +
        ' simulated platform fee, debited from your wallet balance of ' +
        naira(wallet.traderBalanceNaira) + '.</p>';
    }
    $('fundingBody').innerHTML = html;
    var topup = $('fundTopupBtn'), confirm = $('confirmLockBtn');
    if (topup) topup.addEventListener('click', function () {
      doTopUp(F.shortfall(wallet.traderBalanceNaira, active.fareNaira), 'bank', 'fundingStatus');
    });
    if (confirm) confirm.addEventListener('click', function () { lockTrip(active); });
  }

  function doTopUp(amount, method, statusId) {
    if (busy) return;
    setBusy(true);
    var reference = refCode('CP-TOP');
    statusLine(statusId, 'Waiting for simulated anchor confirmation, reference ' + reference + '...');
    setTimeout(function () {
      wallet = F.applyTopUp(wallet, amount,
        { method: method, reference: reference, at: new Date().toISOString() });
      saveWallet(); setBusy(false);
      renderWallet();
      if (active) openWorkspace(active, false);
      statusLine(statusId, 'Top-up confirmed (simulated anchor, ' + reference + '). Balance ' +
        naira(wallet.traderBalanceNaira) + '.');
    }, 900);
  }

  function payoutHtml(driverName) {
    var view = F.driverAvailable(wallet, trips, driverName);
    var rows = [];
    trips.filter(function (t) { return t.driverName === driverName; }).forEach(function (trip) {
      (trip.settled || []).forEach(function (row) {
        rows.push('<li class="ledger-row"><span>' + esc(trip.from) + ' to ' + esc(trip.to) +
          ' · hour ' + (row.hour + 1) + ' ' + row.verdict + '</span><span>' +
          (row.driverPaidStroops > 0 ? '+' + W.formatUsdc(row.driverPaidStroops) : '₦0') +
          (row.traderRefundedStroops > 0
            ? ' · warm deduction ' + W.formatUsdc(row.traderRefundedStroops) + ' refunded to trader' : '') +
          '</span></li>');
      });
    });
    return '<dl class="proof-meta">' +
      metaRow('Earned in slices', W.formatUsdc(view.earnedStroops) + ' testnet') +
      metaRow('Warm deductions', W.formatUsdc(view.warmDeductedStroops) + ' refunded to traders') +
      metaRow('Withdrawn', W.formatUsdc(view.withdrawnStroops)) +
      metaRow('Available to withdraw', W.formatUsdc(view.availableStroops)) + '</dl>' +
      (rows.length ? '<ol class="ledger-list">' + rows.join('') + '</ol>'
        : '<p class="form-note">No settled hours yet. Slices land here as cold hours settle.</p>');
  }
  function renderDriverPayout(trip) {
    $('driverPayoutBody').innerHTML = '<h4>' + esc(trip.driverName) + ' payout wallet</h4>' +
      payoutHtml(trip.driverName);
  }
  function doWithdraw(driverName, statusId) {
    try {
      var out = F.withdraw(wallet, trips, driverName,
        { method: 'bank', reference: refCode('CP-PAY'), at: new Date().toISOString() });
      wallet = out.wallet; saveWallet();
      renderWallet();
      if (active) openWorkspace(active, false);
      statusLine(statusId, 'Withdrawn ' + W.formatUsdc(out.record.stroops) +
        ' testnet USDC to cedis/bank (simulated anchor cash-out, ' + out.record.reference + ').');
    } catch (err) {
      statusLine(statusId, err.message, true);
    }
  }

  function renderSeal(trip) {
    var seal = trip.loggerPubkeyHex ? P.loggerFingerprint(trip.loggerPubkeyHex) : null;
    $('sealBody').innerHTML = trip.flowState === 'assigned' && !trip.sealConfirmed
      ? '<p class="insufficient">At loading: check the sealed logger ID <strong>' + esc(seal) +
        '</strong> on the crate matches, then confirm. The trip cannot start before this.</p>'
      : trip.sealConfirmed
        ? '<p class="form-note">Logger sealed in crate, ID <strong>' + esc(seal || 'confirmed') +
          '</strong>. Both sides saw the same seal before moving.</p>'
        : '<p class="form-note">The logger key seals in the contract at funding, and the physical ' +
          'seal is confirmed at loading before the first hour can settle.</p>';
  }

  function renderWallet() {
    $('traderBalance').textContent = naira(wallet.traderBalanceNaira);
    $('walletLedger').innerHTML = wallet.ledger.length ? wallet.ledger.map(function (row) {
      var label = row.kind === 'topup' ? 'Top-up (' + row.method + ', simulated anchor)'
        : row.kind === 'lock' ? 'Escrow lock, fare ' + naira(row.fareNaira) + ' + fee ' + naira(row.feeNaira)
        : 'Escrow refund, fare and fee returned';
      return '<li class="ledger-row"><span>' + label +
        (row.reference ? ' · ' + esc(row.reference) : '') + '</span><span>' +
        (row.amountNaira > 0 ? '+' : '') + naira(row.amountNaira) + '</span></li>';
    }).join('') : '<li class="ledger-row"><span>Demo starting balance. No movements yet.</span></li>';
    var names = [];
    trips.forEach(function (t) { if (names.indexOf(t.driverName) === -1) names.push(t.driverName); });
    if (!names.length) names = ['Ibrahim'];
    $('driverPayouts').innerHTML = names.map(function (name) {
      var view = F.driverAvailable(wallet, trips, name);
      return '<div class="payout-block"><h4>' + esc(name) + '</h4>' + payoutHtml(name) +
        '<div class="controls"><button type="button" class="btn btn-primary" data-withdraw="' +
        esc(name) + '"' + (view.availableStroops > 0 ? '' : ' disabled') +
        '>Withdraw ' + W.formatUsdc(view.availableStroops) + ' to bank</button></div></div>';
    }).join('');
    Array.prototype.forEach.call($('driverPayouts').querySelectorAll('[data-withdraw]'), function (btn) {
      btn.addEventListener('click', function () {
        doWithdraw(btn.getAttribute('data-withdraw'), 'topupStatus');
      });
    });
    $('payoutHistory').innerHTML = wallet.withdrawals.length ? wallet.withdrawals.map(function (w) {
      return '<li class="ledger-row"><span>' + esc(w.driverName) + ' bank cash-out (simulated anchor) · ' +
        esc(w.reference || '') + '</span><span>' + W.formatUsdc(w.stroops) + '</span></li>';
    }).join('') : '<li class="ledger-row"><span>No withdrawals yet.</span></li>';
  }

  /* ---------- join ---------- */
  $('joinBtn').addEventListener('click', function () {
    var code = $('joinCode').value;
    $('joinError').textContent = '';
    var decoded;
    try { decoded = P.decodeTripCode(code); }
    catch (err) { $('joinError').textContent = err.message; return; }
    var local = trips.filter(function (t) {
      if (decoded.onchainTripId != null) {
        return t.onchainTripId === decoded.onchainTripId && t.createTx === decoded.createTx;
      }
      return !!decoded.loggerPubkeyHex && t.loggerPubkeyHex === decoded.loggerPubkeyHex &&
        t.createdAt === decoded.createdAt;
    })[0];
    if (local) {
      openWorkspace(local, true);
      statusLine('wsStatus', 'Welcome, ' + local.driverName + '. ' +
        (local.flowState === 'invited'
          ? 'You are invited. Read the terms, then accept or reject in the assignment card. '
          : local.onchainTripId != null ? 'The fare is locked in escrow. '
          : 'This trip is not funded yet. ') +
        'The logger seal is ' +
        (local.loggerPubkeyHex ? P.loggerFingerprint(local.loggerPubkeyHex) : 'sealed at funding') + '.');
      return;
    }
    var trip = Object.assign({}, decoded, {
      localId: uid(), status: decoded.onchainTripId != null ? 'assigned' : 'invited',
      flowState: decoded.onchainTripId != null ? 'assigned' : 'invited',
      assignment: { status: decoded.onchainTripId != null ? 'assigned' : 'invited',
        driverName: decoded.driverName, source: 'code' },
      sealConfirmed: decoded.onchainTripId != null,
      settled: [], readOnly: true, readBack: null, cancelTx: null
    });
    openWorkspace(trip, true);
    readBack(trip);
    // Cross-device live status: poll get_trip read-only every 15s. Terms
    // come from the code, status comes from the contract, no keys needed.
    if (readOnlyTimer) clearInterval(readOnlyTimer);
    if (trip.onchainTripId != null) {
      readOnlyTimer = setInterval(function () {
        if (!active || !active.readOnly) { clearInterval(readOnlyTimer); return; }
        readBack(active);
      }, 15000);
      statusLine('wsStatus', 'Read-only live status: polling the contract every 15 seconds. ' +
        'Settling stays on the creating device until a backend exists.');
    }
  });

  /* ---------- history ---------- */
  function renderHistory() {
    var records = P.coldRecordByDriver(trips);
    $('coldRecords').innerHTML = records.map(function (r) {
      var rate = r.coldRate == null ? 'no settled hours yet'
        : Math.round(r.coldRate * 100) + '% cold hours';
      return '<article class="cold-card"><h3>' + esc(r.driverName) + '</h3>' +
        '<span class="cold-rate">' + rate + '</span>' +
        '<p>' + r.coldHours + ' cold · ' + r.partialHours + ' partial · ' + r.warmHours +
        ' warm, across ' + r.trips + ' trip' + (r.trips === 1 ? '' : 's') + ' on this device.</p>' +
        '<p>Earned ' + W.formatUsdc(r.earnedStroops) + ' testnet so far.</p></article>';
    }).join('');
    $('historyEmpty').hidden = trips.length > 0;
    $('historyList').innerHTML = trips.map(function (trip, i) {
      var totals = P.tripTotals(trip);
      var paid = naira(P.stroopsToNaira(totals.driverPaidStroops, trip.fareNaira, trip.totalStroops));
      var refunded = naira(P.stroopsToNaira(totals.traderRefundedStroops, trip.fareNaira, trip.totalStroops));
      return '<li class="history-item" style="animation-delay:' + (i * 45) + 'ms">' +
        '<div><span class="route-line">' + esc(trip.from) + ' to ' + esc(trip.to) + '</span> ' +
        '<span class="status-chip ' + esc(trip.status) + '">' + esc(trip.status) + '</span>' +
        '<div class="meta">' + esc(trip.cargo) + ' · ' + esc(trip.traderName) + ' and ' + esc(trip.driverName) +
        (trip.onchainTripId != null ? ' · testnet trip #' + trip.onchainTripId : ' · not funded') + '</div>' +
        '<div class="meta">paid ' + paid + ' · refunded ' + refunded + ' · ' +
        totals.coldHours + ' cold hours</div></div>' +
        '<button type="button" class="btn btn-ghost" data-open="' + esc(trip.localId) + '">' +
        (trip.status === 'settled' || trip.status === 'cancelled' ? 'Reopen receipt' : 'Open trip') +
        '</button></li>';
    }).join('');
    Array.prototype.forEach.call($('historyList').querySelectorAll('[data-open]'), function (btn) {
      btn.addEventListener('click', function () {
        var trip = trips.filter(function (t) { return t.localId === btn.getAttribute('data-open'); })[0];
        if (trip) openWorkspace(trip, true);
      });
    });
  }

  /* ---------- activity, border dwell, silence, disputes ---------- */
  function renderActivity(trip) {
    var feed = X.sortEvents(trip.activity || [], 'desc');
    $('activityEmpty').hidden = feed.length > 0;
    $('activityFeed').innerHTML = feed.map(function (ev) {
      return '<li class="ledger-row"><span><strong>' + esc(ev.title) + '</strong> ' +
        esc(ev.text || '') + (ev.tx ? ' ' + txLink(ev.tx) : '') +
        '</span><span>' + esc(new Date(ev.atMs || ev.at).toLocaleTimeString()) + '</span></li>';
    }).join('');
  }
  function renderBorder(trip) {
    var health = X.loggerHealth(trip.lastReadingAt || null, Date.now(), 60 * 60 * 1000);
    var dispute = X.disputeState(trip, Date.now());
    var dwellUsed = (trip.settled || []).reduce(function (sum, r) {
      return sum + (r.dwellMinutes || 0); }, 0);
    $('borderBody').innerHTML =
      '<dl class="proof-meta">' +
      metaRow('Border dwell', dwellUsed + ' of 720 minutes used. Warm minutes at the border ' +
        'are forgiven with a signed border attestation (simulator device, real signing), ' +
        'so the driver is not punished for border time.') +
      metaRow('Logger health', esc(health.message)) +
      metaRow('Dispute window', trip.disputeOpen
        ? 'Dispute open. Settlement is paused on-chain until the trader resolves.'
        : esc(dispute.reason || (dispute.open ? 'Open: either side can pause settlement.' : 'Closed.'))) +
      '</dl>' +
      (dwellNextHour ? '<p class="insufficient">Next hour is marked border dwell: even if the crate ' +
        'warms at the border, that slice still pays the driver.</p>' : '');
    $('dwellBtn').textContent = dwellNextHour
      ? 'Border dwell ON for next hour. Tap to clear' : 'Truck at border this hour (dwell)';
    $('dwellBtn').disabled = busy || trip.readOnly || !trip.secrets ||
      ['assigned', 'in-transit'].indexOf(trip.flowState) === -1;
    $('silentBtn').disabled = busy || trip.readOnly ||
      ['assigned', 'in-transit'].indexOf(trip.flowState) === -1;
    $('disputeBtn').hidden = !(trip.onchainTripId != null && !trip.readOnly && trip.secrets &&
      !trip.disputeOpen && ['assigned', 'in-transit'].indexOf(trip.flowState) !== -1);
    $('resolveBtn').hidden = !(trip.disputeOpen && !trip.readOnly && trip.secrets);
    $('disputeBtn').disabled = busy;
    $('resolveBtn').disabled = busy;
    renderExit(trip);
  }
  function renderExit(trip) {
    var exit = X.exitState(trip, Date.now());
    var funded = trip.onchainTripId != null;
    var fmt = function (iso) {
      return iso ? new Date(iso).toLocaleString() : 'not set';
    };
    $('exitBody').innerHTML =
      '<dl class="proof-meta">' +
      metaRow('Exit clock', funded ? esc(exit.message)
        : 'The exit clock starts when escrow is funded. After that, silence ' +
          'cannot trap the fare.') +
      (funded && !exit.closed
        ? metaRow('Expected end', fmt(exit.expectedEndAt)) +
          metaRow('Timeout claim opens', fmt(exit.claimAt) +
            (exit.disputeAutoReleaseAt
              ? ' (dispute auto-release ' + fmt(exit.disputeAutoReleaseAt) + ')' : '')) +
          metaRow('Unproven remainder', W.formatUsdc(exit.remainderStroops || 0) +
            ' testnet refunds the trader on exit; proven cold hours stay paid')
        : '') +
      (exit.cancelProposedBy && !exit.closed
        ? metaRow('Mutual cancel', 'Proposed by the ' + exit.cancelProposedBy +
            '. Waiting for the ' + exit.canAcceptCancelAs + ' to accept.')
        : '') +
      '</dl>' +
      '<p class="form-note">Timeout opens 24 hours after the expected end, or 72 ' +
      'hours after a dispute opens. Anyone can claim it; the caller gains ' +
      'nothing. Exit calls need contract v3, built locally; the live testnet ' +
      'contract is still v2 until it is redeployed.</p>';
    var live = funded && !trip.readOnly && !!trip.secrets && !exit.closed &&
      ['assigned', 'in-transit'].indexOf(trip.flowState) !== -1;
    $('claimTimeoutBtn').hidden = !live;
    $('claimTimeoutBtn').disabled = busy || !exit.claimable;
    $('claimTimeoutBtn').textContent = exit.claimable
      ? 'Claim timeout now, refund ' + W.formatUsdc(exit.remainderStroops || 0)
      : 'Claim timeout (opens ' + fmt(exit.claimAt) + ')';
    $('proposeCancelBtn').hidden = !(live && exit.canProposeCancel);
    $('proposeCancelBtn').disabled = busy;
    $('acceptCancelBtn').hidden = !(live && exit.canAcceptCancelAs);
    $('acceptCancelBtn').disabled = busy;
    if (exit.canAcceptCancelAs) {
      $('acceptCancelBtn').textContent = 'Accept mutual cancel (' +
        exit.canAcceptCancelAs + ', same-device demo)';
    }
  }
  function exitCall(kind) {
    var trip = active;
    if (!trip || busy || !trip.secrets) return;
    setBusy(true);
    statusLine('exitStatus', kind === 'claim_timeout'
      ? 'Claiming the timeout exit on testnet. Unproven slices refund the trader...'
      : kind === 'propose_cancel'
        ? 'Proposing a mutual cancel on testnet...'
        : 'Accepting the mutual cancel on testnet...');
    withKeys(trip).then(function (ctx) {
      var sdk = ctx.sdk;
      var id = sdk.nativeToScVal(BigInt(trip.onchainTripId), { type: 'u64' });
      if (kind === 'claim_timeout') return invoke(sdk, ctx.server, kind, [id], ctx.trader);
      if (kind === 'propose_cancel') {
        return invoke(sdk, ctx.server, kind,
          [id, sdk.Address.fromString(ctx.trader.publicKey()).toScVal()], ctx.trader);
      }
      return invoke(sdk, ctx.server, kind,
        [id, sdk.Address.fromString(ctx.driver.publicKey()).toScVal()], ctx.driver);
    }).then(function (out) {
      if (kind === 'propose_cancel') {
        trip.cancelProposedBy = 'trader';
        logActivity(trip, 'cancel-proposed', { tx: out.hash });
        persist(trip);
        statusLine('exitStatus', 'Mutual cancel proposed. The driver accepts to ' +
          'refund the unproven remainder now; proven cold hours stay paid.');
      } else {
        var refunded = Number(out.value || 0);
        trip.exitRefundStroops = refunded;
        trip.exitReason = kind === 'claim_timeout' ? 'Timeout' : 'MutualCancel';
        trip.exitTx = out.hash;
        trip.cancelProposedBy = null;
        trip.disputeOpen = false;
        trip.disputeOpenedAt = null;
        trip.settledAt = new Date().toISOString();
        trip = F.transition(trip, 'settled');
        logActivity(trip, kind === 'claim_timeout' ? 'timeout-claimed' : 'cancel-accepted',
          { tx: out.hash });
        persist(trip);
        statusLine('exitStatus', 'Exit closed on testnet: ' + W.formatUsdc(refunded) +
          ' refunded to the trader, proven cold hours stay with ' +
          trip.driverName + ', escrow is at zero.');
      }
      openWorkspace(trip, false);
      return readBack(trip);
    }).catch(function (err) {
      statusLine('exitStatus', 'Exit call did not go through (' +
        String(err && err.message || err).slice(0, 140) +
        '). Nothing moved; the trip is unchanged.', true);
    }).then(function () { setBusy(false); });
  }
  $('claimTimeoutBtn').addEventListener('click', function () { exitCall('claim_timeout'); });
  $('proposeCancelBtn').addEventListener('click', function () { exitCall('propose_cancel'); });
  $('acceptCancelBtn').addEventListener('click', function () { exitCall('accept_cancel'); });
  function disputeCall(method) {
    var trip = active;
    if (!trip || busy || !trip.secrets) return;
    setBusy(true);
    statusLine('borderStatus', method === 'raise_dispute'
      ? 'Raising dispute on-chain. Settlement pauses until resolved...'
      : 'Resolving dispute on-chain...');
    withKeys(trip).then(function (ctx) {
      var args = [ctx.sdk.nativeToScVal(BigInt(trip.onchainTripId), { type: 'u64' })];
      var signer = ctx.trader;
      if (method === 'raise_dispute') {
        args.push(ctx.sdk.Address.fromString(ctx.driver.publicKey()).toScVal());
        signer = ctx.driver;
      }
      return invoke(ctx.sdk, ctx.server, method, args, signer);
    }).then(function (out) {
      trip.disputeOpen = method === 'raise_dispute';
      trip.disputeOpenedAt = method === 'raise_dispute' ? new Date().toISOString() : null;
      logActivity(trip, method === 'raise_dispute' ? 'dispute-opened' : 'dispute-resolved',
        { tx: out.hash });
      persist(trip);
      statusLine('borderStatus', method === 'raise_dispute'
        ? 'Dispute open on-chain. Hours cannot settle until the trader resolves.'
        : 'Dispute resolved on-chain. Settlement can continue.');
      openWorkspace(trip, false);
    }).catch(function (err) {
      statusLine('borderStatus', 'Dispute call failed (' +
        String(err && err.message || err).slice(0, 140) + ').', true);
    }).then(function () { setBusy(false); });
  }
  $('dwellBtn').addEventListener('click', function () {
    dwellNextHour = !dwellNextHour;
    if (active) openWorkspace(active, false);
    statusLine('borderStatus', dwellNextHour
      ? 'Border dwell marked for the next hour. Submit it warm or cold: the slice pays the driver.'
      : 'Border dwell cleared for the next hour.');
  });
  $('silentBtn').addEventListener('click', function () {
    if (!active) return;
    active.lastReadingAt = Date.now() - 8 * 60 * 60 * 1000;
    logActivity(active, 'logger-silent', {});
    persist(active); openWorkspace(active, false);
    statusLine('borderStatus', 'Logger silence simulated (8 hours, labelled). In production this ' +
      'alerts both sides; no slice settles without a signed batch.', true);
  });
  $('disputeBtn').addEventListener('click', function () { disputeCall('raise_dispute'); });
  $('resolveBtn').addEventListener('click', function () { disputeCall('resolve_dispute'); });

  /* ---------- workspace controls ---------- */
  $('coolingBtn').addEventListener('click', function () {
    cooling = !cooling;
    $('coolingBtn').classList.toggle('on', !cooling);
    $('coolingBtn').textContent = cooling ? 'Driver switches off cooling' : 'Cooling is OFF. Switch it back on';
    if (active) renderTemp(cooling ? active.thresholdC - 2 : active.thresholdC + 12);
    statusLine('loggerStatus', cooling
      ? 'Cooling back on. The next signed hour should stay cold.'
      : 'Cooling off to save fuel. The next signed hour will run warm and refund.');
  });
  $('submitHourBtn').addEventListener('click', function () { submitHour(); });
  $('runRestBtn').addEventListener('click', function () {
    (function next() {
      if (!active || active.settled.length >= active.hours) return;
      submitHour().then(function (ok) { if (ok) next(); });
    })();
  });
  $('sealBtn').addEventListener('click', function () {
    if (!active || active.flowState !== 'assigned') return;
    active.sealConfirmed = true;
    active.lastReadingAt = Date.now();
    logActivity(active, 'sealed', {});
    persist(active); openWorkspace(active, false);
    statusLine('loggerStatus', 'Logger seal confirmed at loading. Trip can start, first hour is ready to settle.');
  });
  $('withdrawBtn').addEventListener('click', function () {
    if (active) doWithdraw(active.driverName, 'wsStatus');
  });
  $('topupBtn').addEventListener('click', function () {
    var amount = Number($('topupAmount').value);
    if (!isFinite(amount) || amount < 1000) {
      statusLine('topupStatus', 'Enter a top-up of at least 1,000 naira.', true);
      return;
    }
    doTopUp(amount, $('topupMethod').value, 'topupStatus');
  });
  $('cancelBtn').addEventListener('click', cancelTrip);
  $('retryBtn').addEventListener('click', function () {
    if (active && !busy) lockTrip(active);
  });
  function copyText(text, btn, label) {
    function done() { btn.textContent = 'Copied'; setTimeout(function () { btn.textContent = label; }, 1600); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () { fallback(); });
    } else fallback();
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { /* user can copy manually */ }
      document.body.removeChild(ta);
    }
  }
  $('copyCodeBtn').addEventListener('click', function () {
    copyText($('wsCode').value, $('copyCodeBtn'), 'Copy trip code');
  });
  $('copyReceiptBtn').addEventListener('click', function () {
    copyText($('receiptText').textContent, $('copyReceiptBtn'), 'Copy receipt');
  });

  renderPreview();
  renderBoard();
  renderInbox();
  renderWallet();
  renderHistory();
  if (trips.length) openWorkspace(trips[0], false);

  // Headless verification hook. Summaries only, never secret keys.
  window.__chillpayProduct = {
    summary: function () {
      return {
        trips: trips.map(function (t) {
          var copy = Object.assign({}, t);
          delete copy.secrets;
          return copy;
        }),
        activeStatus: active ? active.status : null,
        activeFlowState: active ? active.flowState : null,
        activeTripId: active ? active.onchainTripId : null,
        traderBalanceNaira: wallet.traderBalanceNaira,
        withdrawals: wallet.withdrawals.length
      };
    }
  };
})();
