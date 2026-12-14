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
    ['traderName', 'driverName', 'from', 'to', 'cargo', 'thresholdC', 'hours', 'fareNaira', 'graceMinutes']
      .forEach(function (k) { data[k] = form.elements[k].value; });
    return data;
  }
  function paintErrors(errors) {
    Object.keys(errors || {}).length; // no-op keeps shape obvious
    ['traderName', 'driverName', 'from', 'to', 'cargo', 'thresholdC', 'hours', 'fareNaira', 'graceMinutes']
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
    $('mirrorNote').textContent = 'Testnet mirror: ' + naira(v.fareNaira) + ' locks as ' +
      W.formatXlm(v.totalStroops) + ' of testnet XLM (1 XLM per ₦10,000). Testnet only, not a price quote.';
    renderDriverChoice(v);
    $('previewSummary').textContent = v.from + ' to ' + v.to + ' · ' + v.hours + ' hours · limit ' +
      v.thresholdC + '°C · ' + v.graceMinutes + ' warm minutes of grace per hour.';
    $('previewSlices').innerHTML = P.previewSlices(v).map(function (s, i) {
      return '<li class="preview-slice" style="animation-delay:' + (i * 45) + 'ms">' +
        '<span class="hr">HOUR ' + (s.hour + 1) + '</span>' +
        '<span class="amt">' + naira(s.naira) + '</span>' +
        '<span class="xlm">' + W.formatXlm(s.stroops) + ' testnet</span></li>';
    }).join('');
    return checked;
  }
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
  function bytesToHex(bytes) {
    return Array.prototype.map.call(bytes, function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('');
  }
  function setBusy(on) {
    busy = on;
    $('createBtn').disabled = on;
    renderWorkspaceButtons();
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
      trip.traderAddr = trader.publicKey();
      trip.driverAddr = driver.publicKey();
      trip.loggerPubkeyHex = bytesToHex(logger.rawPublicKey());
      // Throwaway testnet secrets, kept only in this browser so the trip can
      // settle, cancel and reopen here. Never real keys, never in the code.
      trip.secrets = { trader: trader.secret(), driver: driver.secret(), logger: logger.secret() };
      persist(trip);
      statusLine('fundingStatus', 'Funding throwaway keys from friendbot...');
      return Promise.all([fundFromFriendbot(trader.publicKey()), fundFromFriendbot(driver.publicKey())])
        .then(function () {
          statusLine('fundingStatus', 'Locking ' + W.formatXlm(trip.totalStroops) +
            ' testnet XLM in the contract and sealing logger ' +
            P.loggerFingerprint(trip.loggerPubkeyHex) + '...');
          var addr = function (a) { return sdk.Address.fromString(a).toScVal(); };
          var nativeSac = sdk.Asset.native().contractId(sdk.Networks.TESTNET);
          return invoke(sdk, server, 'create_trip', [
            addr(trader.publicKey()),
            addr(driver.publicKey()),
            sdk.xdr.ScVal.scvBytes(logger.rawPublicKey()),
            addr(nativeSac),
            sdk.nativeToScVal(BigInt(trip.totalStroops), { type: 'i128' }),
            sdk.nativeToScVal(trip.hours, { type: 'u32' }),
            sdk.nativeToScVal(trip.thresholdCx10, { type: 'i32' }),
            sdk.nativeToScVal(trip.graceBps, { type: 'u32' })
          ], trader);
        })
        .then(function (create) {
          trip.onchainTripId = Number(create.value);
          trip.createTx = create.hash;
          trip.error = null;
          var debit = F.debitForLock(wallet, trip.fareNaira,
            { tripLocalId: trip.localId, at: new Date().toISOString() });
          wallet = debit.wallet; saveWallet();
          trip.funding = { fareNaira: debit.quote.fareNaira, feeNaira: debit.quote.feeNaira,
            totalDebitNaira: debit.quote.totalDebitNaira, status: 'funded',
            fundedAt: new Date().toISOString() };
          trip = F.markAssigned(trip);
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
        logger: sdk.Keypair.fromSecret(trip.secrets.logger)
      };
    });
  }

  function submitHour() {
    var trip = active;
    if (!trip || busy || trip.readOnly || !trip.secrets) return Promise.resolve(false);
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
        sdk.xdr.ScVal.scvBytes(signature)
      ], ctx.trader);
    }).then(function (out) {
      var paid = Number(out.value[0]);
      var refunded = Number(out.value[1]);
      trip.settled.push({
        hour: hour,
        verdict: refunded === 0 ? 'cold' : (paid === 0 ? 'warm' : 'partial'),
        tx: out.hash, driverPaidStroops: paid, traderRefundedStroops: refunded,
        cooling: cooling, readings: readings
      });
      if (trip.settled.length >= trip.hours) {
        trip = F.transition(trip, 'settled');
      } else if (trip.flowState === 'assigned') {
        trip = F.transition(trip, 'in-transit');
      }
      persist(trip);
      statusLine('loggerStatus', 'Hour ' + (hour + 1) + ' settled on testnet: driver +' +
        W.formatXlm(paid) + ', trader refunded ' + W.formatXlm(refunded) + '.');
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
        var contract = new sdk.Contract(W.CONTRACT_ID);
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
          settledHours: Number(v.settled_hours)
        };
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
      statusLine('wsStatus', 'Cancelled. ' + W.formatXlm(trip.totalStroops) + ' testnet XLM returned to the trader.');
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
    $('wsEarned').textContent = naira(P.stroopsToNaira(totals.driverPaidStroops, trip.fareNaira, trip.totalStroops));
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
      metaRow(trip.onchainTripId == null ? 'Fare to lock' : 'Locked fare', naira(trip.fareNaira) + ' (' + W.formatXlm(trip.totalStroops) + ' testnet)') +
      metaRow('Route', esc(trip.from) + ' to ' + esc(trip.to)) +
      metaRow('Hours', trip.hours + ' · ' + totals.settledHours + ' settled') +
      metaRow('Temperature limit', trip.thresholdC + '°C') +
      metaRow('Sealed logger ID', esc(seal)) +
      metaRow('Earned so far', W.formatXlm(totals.driverPaidStroops) + ' testnet');
    $('wsCode').value = P.encodeTripCode(trip);

    var rows = metaRow('Contract',
      '<a href="' + W.explorerContractUrl(W.CONTRACT_ID) + '" target="_blank" rel="noopener">' +
      W.shortAddr(W.CONTRACT_ID) + '</a>');
    if (trip.onchainTripId != null) rows += metaRow('Trip', '#' + trip.onchainTripId);
    if (trip.createTx) rows += metaRow('Lock tx', txLink(trip.createTx));
    if (trip.cancelTx) rows += metaRow('Cancel tx', txLink(trip.cancelTx));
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
        ? '<span class="ph-what">driver +' + W.formatXlm(row.driverPaidStroops) +
          ' · refund ' + W.formatXlm(row.traderRefundedStroops) + '</span>' + txLink(row.tx)
        : '<span class="ph-waiting">' + (trip.onchainTripId == null ? 'not locked' : 'waiting') + '</span>';
      return '<li class="proof-hour ' + (row ? 'confirmed' : '') + '"><span class="ph-hr">HOUR ' +
        (i + 1) + '</span>' + right + '</li>';
    }).join('');
    if (trip.readBack) {
      $('readBack').hidden = false;
      $('readBack').textContent = 'Contract read-back (get_trip): status ' + trip.readBack.status +
        ', driver paid ' + W.formatXlm(trip.readBack.driverPaidStroops) +
        ', trader refunded ' + W.formatXlm(trip.readBack.traderRefundedStroops) +
        ', ' + trip.readBack.settledHours + ' of ' + trip.hours + ' hours settled.';
    } else $('readBack').hidden = true;

    var done = trip.status === 'settled' || trip.status === 'cancelled';
    $('receipt').hidden = !done;
    if (done) $('receiptText').textContent = P.receiptText(trip);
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
        'code to open the invitation and accept or reject. ' +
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
      persist(next); renderInbox(); openWorkspace(next, false);
      statusLine('assignmentStatus', 'Invitation expired (simulated clock). Trip is back on the board.');
    });
  }
  function respond(accept) {
    try {
      var next = F.respondToInvite(active, accept, {});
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
        metaRow('Fare locked', naira(trip.fareNaira) + ' (' + W.formatXlm(trip.totalStroops) + ' testnet)') +
        metaRow('Platform fee', naira(quote.feeNaira) + ' simulated, refunded on cancel before start') +
        metaRow('Total debited', naira(quote.totalDebitNaira)) +
        metaRow('Lock tx', trip.createTx ? txLink(trip.createTx) : 'pending') + '</dl>' +
        '<p class="form-note">Funding receipt: wallet debited ' + naira(quote.totalDebitNaira) +
        ', escrow holds the fare, slices settle from there. Testnet XLM mirror, USDC anchor is roadmap.</p>';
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
          '<p class="form-note">Confirming locks the fare in the Soroban contract as testnet XLM ' +
          'mirror and seals the logger key. Your simulated wallet is charged only after the lock confirms.</p>';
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
          (row.driverPaidStroops > 0 ? '+' + W.formatXlm(row.driverPaidStroops) : '₦0') +
          (row.traderRefundedStroops > 0
            ? ' · warm deduction ' + W.formatXlm(row.traderRefundedStroops) + ' refunded to trader' : '') +
          '</span></li>');
      });
    });
    return '<dl class="proof-meta">' +
      metaRow('Earned in slices', W.formatXlm(view.earnedStroops) + ' testnet') +
      metaRow('Warm deductions', W.formatXlm(view.warmDeductedStroops) + ' refunded to traders') +
      metaRow('Withdrawn', W.formatXlm(view.withdrawnStroops)) +
      metaRow('Available to withdraw', W.formatXlm(view.availableStroops)) + '</dl>' +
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
      statusLine(statusId, 'Withdrawn ' + W.formatXlm(out.record.stroops) +
        ' testnet mirror to bank (simulated anchor cash-out, ' + out.record.reference + ').');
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
        '>Withdraw ' + W.formatXlm(view.availableStroops) + ' to bank</button></div></div>';
    }).join('');
    Array.prototype.forEach.call($('driverPayouts').querySelectorAll('[data-withdraw]'), function (btn) {
      btn.addEventListener('click', function () {
        doWithdraw(btn.getAttribute('data-withdraw'), 'topupStatus');
      });
    });
    $('payoutHistory').innerHTML = wallet.withdrawals.length ? wallet.withdrawals.map(function (w) {
      return '<li class="ledger-row"><span>' + esc(w.driverName) + ' bank cash-out (simulated anchor) · ' +
        esc(w.reference || '') + '</span><span>' + W.formatXlm(w.stroops) + '</span></li>';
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
        '<p>Earned ' + W.formatXlm(r.earnedStroops) + ' testnet so far.</p></article>';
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
