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
  var STORE_KEY = 'chillpay.trips.v1';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function naira(n) { return '₦' + Math.round(n).toLocaleString('en-NG'); }
  function uid() { return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

  var trips = loadTrips();
  var active = null;      // trip record shown in the workspace
  var cooling = true;
  var busy = false;
  var submitAttempted = false;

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
    ['new', 'join', 'history'].forEach(function (v) { $('view-' + v).hidden = v !== name; });
    if (name === 'history') renderHistory();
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
    var trip = Object.assign({}, checked.value, {
      localId: uid(), status: 'draft', settled: [], createdAt: new Date().toISOString(),
      onchainTripId: null, createTx: null, cancelTx: null, readBack: null, error: null
    });
    persist(trip);
    lockTrip(trip);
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
    setBusy(true);
    statusLine('createStatus', 'Making throwaway testnet keys in your browser...');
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
      statusLine('createStatus', 'Funding throwaway keys from friendbot...');
      return Promise.all([fundFromFriendbot(trader.publicKey()), fundFromFriendbot(driver.publicKey())])
        .then(function () {
          statusLine('createStatus', 'Locking ' + W.formatXlm(trip.totalStroops) +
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
          trip.status = 'locked';
          trip.error = null;
          persist(trip);
          statusLine('createStatus', 'Locked. Trip #' + trip.onchainTripId +
            ' is live on Stellar testnet. Give the driver the trip code below.');
          openWorkspace(trip, true);
        });
    }).catch(function (err) {
      trip.status = 'draft';
      trip.error = String(err && err.message || err).slice(0, 160);
      persist(trip);
      statusLine('createStatus', 'Locking failed (' + trip.error + '). ' +
        'The trip is saved as a local draft below. No hashes invented. Retry when the network is back.', true);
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
    if (trip.status !== 'locked' && trip.status !== 'in-transit') return Promise.resolve(false);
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
      trip.status = trip.settled.length >= trip.hours ? 'settled' : 'in-transit';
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
    if (!trip || busy || trip.readOnly || !trip.secrets) return;
    if (trip.status !== 'locked' || trip.settled.length > 0) return;
    setBusy(true);
    statusLine('wsStatus', 'Cancelling before start on testnet. The full lock returns to the trader key...');
    withKeys(trip).then(function (ctx) {
      return invoke(ctx.sdk, ctx.server, 'cancel_before_start', [
        ctx.sdk.nativeToScVal(BigInt(trip.onchainTripId), { type: 'u64' })
      ], ctx.trader);
    }).then(function (out) {
      trip.cancelTx = out.hash;
      trip.status = 'cancelled';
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
    var canSettle = !busy && !trip.readOnly && !!trip.secrets &&
      (trip.status === 'locked' || trip.status === 'in-transit') && trip.settled.length < trip.hours;
    $('submitHourBtn').disabled = !canSettle;
    $('submitHourBtn').textContent = trip.settled.length >= trip.hours
      ? 'All hours settled' : 'Submit hour ' + (trip.settled.length + 1) + ' of ' + trip.hours;
    $('runRestBtn').disabled = !canSettle;
    $('coolingBtn').disabled = busy || trip.status === 'settled' || trip.status === 'cancelled';
    $('cancelBtn').hidden = !(trip.status === 'locked' && trip.settled.length === 0 && trip.secrets && !trip.readOnly);
    $('cancelBtn').disabled = busy;
    $('retryBtn').hidden = !(trip.status === 'draft' && !trip.readOnly);
    $('retryBtn').disabled = busy;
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
      ? 'Stellar testnet trip #' + trip.onchainTripId : 'Local draft, not locked yet';
    $('wsTitle').textContent = trip.from + ' to ' + trip.to;
    $('wsSub').textContent = trip.cargo + ' · Trader ' + trip.traderName + ' · Driver ' + trip.driverName +
      ' · limit ' + trip.thresholdC + '°C · ' + trip.graceMinutes + ' warm minutes of grace per hour';
    var badge = $('wsBadge');
    badge.textContent = trip.readOnly ? 'Read-only join' :
      trip.status === 'draft' ? 'Draft, not locked' :
      trip.status === 'locked' ? 'Locked, ready to move' :
      trip.status === 'in-transit' ? 'In transit, settling hourly' :
      trip.status === 'settled' ? 'Settled' : 'Cancelled';
    badge.className = 'proof-badge' + (trip.status === 'draft' || trip.status === 'cancelled' ? ' warn' : '');
    $('wsFrom').textContent = trip.from;
    $('wsTo').textContent = trip.to;
    $('wsTruck').style.left = (totals.settledHours / trip.hours * 100) + '%';
    $('wsLockedLabel').textContent = trip.status === 'draft' ? 'Fare to lock' : 'Still locked';
    $('wsLocked').textContent = trip.status === 'draft' ? naira(trip.fareNaira)
      : naira(P.stroopsToNaira(totals.lockedStroops, trip.fareNaira, trip.totalStroops));
    $('wsEarnedLabel').textContent = trip.driverName + ' earned';
    $('wsEarned').textContent = naira(P.stroopsToNaira(totals.driverPaidStroops, trip.fareNaira, trip.totalStroops));
    $('wsRefunded').textContent = naira(P.stroopsToNaira(totals.traderRefundedStroops, trip.fareNaira, trip.totalStroops));

    var preview = P.previewSlices(trip);
    $('wsSlices').innerHTML = preview.map(function (s, i) {
      var row = trip.settled[i];
      var cls = row ? row.verdict : (i === trip.settled.length && trip.status !== 'draft' ? 'live' : '');
      var verdict = row
        ? (row.verdict === 'cold' ? 'paid to driver' : row.verdict === 'warm' ? 'refunded' : 'split')
        : (trip.status === 'draft' ? 'not locked' : 'locked');
      return '<li class="slice ' + cls + '"><span class="hr">HOUR ' + (i + 1) + '</span>' +
        '<span class="amt">' + naira(s.naira) + '</span>' +
        '<span class="verdict">' + verdict + '</span></li>';
    }).join('');

    var seal = trip.loggerPubkeyHex ? P.loggerFingerprint(trip.loggerPubkeyHex) : 'seals at locking';
    $('driverMeta').innerHTML =
      metaRow(trip.status === 'draft' ? 'Fare to lock' : 'Locked fare', naira(trip.fareNaira) + ' (' + W.formatXlm(trip.totalStroops) + ' testnet)') +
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
    $('proofBadge').textContent = trip.status === 'draft' ? 'Local draft only' :
      trip.status === 'settled' ? 'Settled on testnet' : 'Stellar testnet';
    $('proofBadge').className = 'proof-badge' + (trip.status === 'draft' ? ' warn' : '');
    $('proofHours').innerHTML = preview.map(function (s, i) {
      var row = trip.settled[i];
      var right = row
        ? '<span class="ph-what">driver +' + W.formatXlm(row.driverPaidStroops) +
          ' · refund ' + W.formatXlm(row.traderRefundedStroops) + '</span>' + txLink(row.tx)
        : '<span class="ph-waiting">' + (trip.status === 'draft' ? 'not locked' : 'waiting') + '</span>';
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
    if (trip.status === 'draft' && trip.error) {
      statusLine('wsStatus', 'Last locking attempt failed (' + trip.error +
        '). This draft is saved on this device. Retry makes fresh throwaway keys.', true);
    } else if (trip.readOnly) {
      statusLine('wsStatus', 'Read-only join: these terms came from the trip code. Settling happens on the device that sealed the logger, until a backend exists.');
    }
    renderTemp(cooling ? trip.thresholdC - 2 : trip.thresholdC + 12);
    renderWorkspaceButtons();
    if (scroll) $('workspace').scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      statusLine('wsStatus', 'Welcome back, ' + local.driverName + '. ' +
        (local.status === 'draft' ? 'This trip is still a local draft. Retry locking from the workspace. '
          : 'The fare is locked. ') +
        'The logger seal is ' +
        (local.loggerPubkeyHex ? P.loggerFingerprint(local.loggerPubkeyHex) : 'pending') + '.');
      return;
    }
    var trip = Object.assign({}, decoded, {
      localId: uid(), status: decoded.onchainTripId != null ? 'locked' : 'draft',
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
        (trip.onchainTripId != null ? ' · testnet trip #' + trip.onchainTripId : ' · local draft') + '</div>' +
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
        activeTripId: active ? active.onchainTripId : null
      };
    }
  };
})();
