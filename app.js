'use strict';
/* ChillPay scene + live Stellar testnet wiring.
   Judge path: press Start trip, no wallet. The browser makes throwaway
   testnet keys, friendbot funds them, 8 testnet XLM lock in the Soroban
   contract, and each hour settles on-chain as the scene plays. If live
   wiring fails, the scene still plays and settles locally, and the proof
   panel says so plainly. Hashes appear only after network confirmation. */
(function () {
  var TOTAL_KOBO = 15000000; // ₦150,000 fare = 100 USDC escrow = GH₵1,250 at demo rates; showcase settles v1 as 8 testnet XLM
  var HOURS = 8;
  var READINGS_PER_HOUR = 6; // one signed reading every 10 minutes
  var TICK_MS = 420;
  var W = window.ChillPayWiring;

  var slicesEl = document.getElementById('slices');
  var startBtn = document.getElementById('startBtn');
  var coolBtn = document.getElementById('coolBtn');
  var resetBtn = document.getElementById('resetBtn');
  var hint = document.getElementById('hint');
  var needle = document.getElementById('needle');
  var tempText = document.getElementById('tempText');
  var frost = document.getElementById('frost');
  var ice = document.getElementById('iceLevel');
  var truck = document.getElementById('truck');
  var loggerState = document.getElementById('loggerState');
  var receipt = document.getElementById('receipt');
  var proofMessage = document.getElementById('proofMessage');
  var proofMeta = document.getElementById('proofMeta');
  var proofHours = document.getElementById('proofHours');
  var proofReadback = document.getElementById('proofReadback');
  var proofBadge = document.getElementById('proofBadge');

  var sliceAmounts = window.ChillPaySlices.splitSlices(TOTAL_KOBO, HOURS);
  var state;
  var proof = W.initialProof(HOURS);
  var live = null; // { sdk, server, trader, driver, logger, tripId, seq, queue, failed }

  function naira(kobo) { return '₦' + Math.round(kobo / 100).toLocaleString('en-NG'); }
  function cedis(kobo) { return 'GH₵' + (kobo / TOTAL_KOBO * 1250).toFixed(2); }
  function usdc(kobo) { return (kobo / TOTAL_KOBO * 100).toFixed(2) + ' USDC'; }

  /* ---------- proof panel ---------- */
  function proofEvent(ev) { proof = W.reduceProof(proof, ev); renderProof(); }

  function metaRow(label, valueHtml) {
    return '<div><dt>' + label + '</dt><dd>' + valueHtml + '</dd></div>';
  }
  function txLink(hash) {
    return '<a href="' + W.explorerTxUrl(hash) + '" target="_blank" rel="noopener">' + W.shortHash(hash) + '</a>';
  }

  function renderProof() {
    proofMessage.textContent = proof.message;
    proofBadge.textContent =
      proof.phase === 'done' ? 'Settled on testnet' :
      proof.phase === 'live' ? 'Live · settling' :
      proof.phase === 'funding' || proof.phase === 'locking' ? 'Connecting…' :
      proof.phase === 'partial' ? 'Partly live' :
      proof.phase === 'local' ? 'Local only' : 'Stellar testnet';
    proofBadge.className = 'proof-badge' + (proof.phase === 'local' || proof.phase === 'partial' ? ' warn' : '');

    var rows = metaRow('Contract',
      '<a href="' + W.explorerContractUrl(proof.contractId) + '" target="_blank" rel="noopener">' +
      W.shortAddr(proof.contractId) + '</a>');
    if (proof.tripId !== null) rows += metaRow('Trip', '#' + proof.tripId + ' · showcase v1, 8 testnet XLM locked');
    if (proof.createTx) rows += metaRow('Lock tx', txLink(proof.createTx));
    if (proof.trader) rows += metaRow('Trader key',
      '<a href="' + W.explorerAccountUrl(proof.trader) + '" target="_blank" rel="noopener">' + W.shortAddr(proof.trader) + '</a> (throwaway)');
    if (proof.driver) rows += metaRow('Driver key',
      '<a href="' + W.explorerAccountUrl(proof.driver) + '" target="_blank" rel="noopener">' + W.shortAddr(proof.driver) + '</a> (throwaway)');
    proofMeta.innerHTML = rows;

    proofHours.innerHTML = proof.hours.map(function (h) {
      var right;
      if (h.status === 'confirmed') {
        var paid = Number(h.driverPaid), refunded = Number(h.traderRefunded);
        var what = refunded === 0 ? 'driver +' + W.formatXlm(paid)
          : paid === 0 ? 'trader refunded ' + W.formatXlm(refunded)
          : 'driver +' + W.formatXlm(paid) + ' · refund ' + W.formatXlm(refunded);
        right = '<span class="ph-what">' + what + '</span>' + txLink(h.tx);
      } else if (h.status === 'pending') right = '<span class="ph-pending">settling on testnet…</span>';
      else if (h.status === 'local') right = '<span class="ph-local">local only</span>';
      else right = '<span class="ph-waiting">waiting</span>';
      return '<li class="proof-hour ' + h.status + '"><span class="ph-hr">HOUR ' + (h.hour + 1) + '</span>' + right + '</li>';
    }).join('');

    if (proof.readBack) {
      proofReadback.hidden = false;
      proofReadback.textContent = 'Contract read-back (get_trip): status ' + proof.readBack.status +
        ', driver paid ' + W.formatXlm(proof.readBack.driverPaid) +
        ', trader refunded ' + W.formatXlm(proof.readBack.traderRefunded) +
        ', ' + proof.readBack.settledHours + ' of 8 hours settled.';
    } else proofReadback.hidden = true;
  }

  /* ---------- scene ---------- */
  function buildSlices() {
    slicesEl.innerHTML = '';
    sliceAmounts.forEach(function (amt, i) {
      var li = document.createElement('li');
      li.className = 'slice';
      li.innerHTML = '<span class="hr">HOUR ' + (i + 1) + '</span>' +
        '<span class="amt">' + cedis(amt) + '</span>' +
        '<span class="verdict">locked</span>';
      slicesEl.appendChild(li);
    });
  }

  function reset() {
    if (state && state.timer) clearInterval(state.timer);
    state = { hour: 0, reading: 0, readings: [], temp: 2, cooling: true,
              driver: 0, refunded: 0, running: false, timer: null, coldHours: 0, warmHours: 0 };
    live = null;
    proof = W.initialProof(HOURS);
    buildSlices(); renderProof();
    renderTemp(2); renderTotals(); renderScene();
    if (truck) truck.style.left = '0%';
    if (window.ChillScene) { ChillScene.setProgress(0); ChillScene.setTemp(2); ChillScene.setRunning(false); }
    receipt.hidden = true;
    startBtn.disabled = false; startBtn.textContent = 'Start trip';
    coolBtn.disabled = true; coolBtn.classList.remove('on');
    coolBtn.textContent = 'Driver switches off cooling';
    resetBtn.hidden = true;
    hint.textContent = 'Press start, then try switching the cooling off mid-trip. Watch the money.';
    loggerState.textContent = 'signing readings';
  }

  function renderTemp(t) {
    tempText.textContent = t.toFixed(1) + '°C';
    var angle = -55 + Math.max(0, Math.min(1, (t + 2) / 20)) * 110;
    if (needle) needle.style.transform = 'rotate(' + angle + 'deg)';
    var arc = document.querySelector('.dial-arc');
    if (arc) arc.style.stroke = t <= 4 ? '#4aa3c7' : '#e08a3c';
    if (window.ChillScene) ChillScene.setTemp(t);
    document.body.classList.toggle('is-warm', t > 4);
  }

  function renderScene() {
    var warm = state.temp > 4;
    if (frost) frost.style.opacity = warm ? '0.15' : '0.9';
    var melt = Math.min(1, state.warmHours * 0.55 + (warm ? 0.3 : 0));
    if (ice) {
      ice.setAttribute('y', 196 + melt * 46);
      ice.setAttribute('height', 102 - melt * 46);
      ice.setAttribute('fill', warm ? 'url(#warmGrad)' : 'url(#iceGrad)');
    }
  }

  function renderTotals() {
    document.getElementById('driverTotal').textContent = cedis(state.driver);
    document.getElementById('refundTotal').textContent = naira(state.refunded);
    document.getElementById('lockedTotal').textContent = usdc(TOTAL_KOBO - state.driver - state.refunded);
  }

  function tick() {
    var target = state.cooling ? 2 : 16;
    state.temp += (target - state.temp) * 0.34 + (Math.random() - 0.5) * 0.5;
    state.temp = Math.max(-1, Math.min(18, state.temp));
    state.readings.push({ tempC: Math.round(state.temp * 10) / 10, minutes: 10 });
    renderTemp(state.temp); renderScene();
    loggerState.textContent = 'signed ' + (state.hour * READINGS_PER_HOUR + state.readings.length) + ' readings';
    state.reading++;
    if (state.reading >= READINGS_PER_HOUR) settleHour();
  }

  function settleHour() {
    var i = state.hour;
    var readings = state.readings;
    var result = window.ChillPaySlices.evaluateHour(sliceAmounts[i], readings);
    var li = slicesEl.children[i];
    li.classList.remove('live');
    li.classList.add(result.verdict);
    li.querySelector('.verdict').textContent =
      result.verdict === 'cold' ? 'paid to driver' :
      result.verdict === 'warm' ? 'refunded' : 'split ' + Math.round(result.coldFraction * 100) + '% cold';
    state.driver += result.driverPaid;
    state.refunded += result.traderRefunded;
    if (result.verdict === 'cold') state.coldHours++; else state.warmHours++;
    renderTotals(); renderScene();

    // Live settlement rides behind the scene; the queue keeps hours in order.
    if (live && !live.failed) {
      proofEvent({ type: 'hour-pending', hour: i });
      queueLiveHour(i, readings);
    } else if (proof.phase !== 'idle') {
      proofEvent({ type: 'hour-local', hour: i });
    }

    state.hour++; state.reading = 0; state.readings = [];
    if (truck) truck.style.left = (state.hour / HOURS * 100) + '%';
    if (window.ChillScene) ChillScene.setProgress(state.hour / HOURS);
    if (state.hour >= HOURS) return finish();
    slicesEl.children[state.hour].classList.add('live');
  }

  function finish() {
    clearInterval(state.timer); state.running = false;
    if (window.ChillScene) ChillScene.setRunning(false);
    coolBtn.disabled = true; resetBtn.hidden = false;
    startBtn.textContent = 'Trip complete';
    hint.textContent = 'That is the whole product: the temperature record decided who got paid.';
    document.getElementById('receiptLine').textContent =
      'Delivered in Accra. ' + state.coldHours + ' cold hour' + (state.coldHours === 1 ? '' : 's') +
      ' paid the driver ' + cedis(state.driver) + '. ' +
      (state.refunded > 0
        ? naira(state.refunded) + ' refunded to Mama Ngozi for warm time, automatically.'
        : 'No warm time, no refund. Full fare earned.');
    document.getElementById('receiptNote').textContent =
      proof.phase === 'live' || proof.phase === 'done'
        ? 'Each release above is a real Soroban transaction on Stellar testnet. Hashes are in the live proof panel, beside the claim.'
        : 'This run settled locally because live testnet wiring did not complete. The proof panel says exactly what happened; no hashes were invented.';
    receipt.hidden = false;
    receipt.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (live && !live.failed) {
      live.queue.then(function () {
        if (!live || live.failed) return;
        return readBackTrip().then(function () { proofEvent({ type: 'done' }); });
      }).catch(function () { /* failure already surfaced in the panel */ });
    }
  }

  /* ---------- live testnet wiring ---------- */
  function loadSdk() {
    if (window.StellarSdk) return Promise.resolve(window.StellarSdk);
    // Vendored bundle first; jsDelivr fallback serves the byte-identical
    // @stellar/stellar-sdk 14.6.1 minimal build (sha256 verified) for
    // hosts where the 838KB vendor file is not deployed.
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
    return Promise.race([
      promise,
      new Promise(function (_, reject) { setTimeout(function () { reject(new Error(label + ' timed out')); }, ms); })
    ]);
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
      var contract = new sdk.Contract(W.SHOWCASE_CONTRACT_ID);
      var tx = new sdk.TransactionBuilder(account, {
        fee: sdk.BASE_FEE, networkPassphrase: sdk.Networks.TESTNET
      }).addOperation(contract.call(method, ...args)).setTimeout(120).build();
      return submitTx(sdk, server, tx, signer);
    }).then(function (out) {
      return { hash: out.hash, value: out.res.returnValue ? sdk.scValToNative(out.res.returnValue) : null };
    });
  }

  function startLive() {
    return loadSdk().then(function (sdk) {
      var server = new sdk.rpc.Server(W.RPC_URL);
      var trader = sdk.Keypair.random();
      var driver = sdk.Keypair.random();
      var logger = sdk.Keypair.random(); // Ed25519 device key, sealed at loading
      proofEvent({ type: 'funding', trader: trader.publicKey(), driver: driver.publicKey() });
      return Promise.all([fundFromFriendbot(trader.publicKey()), fundFromFriendbot(driver.publicKey())])
        .then(function () {
          proofEvent({ type: 'locking' });
          var addr = function (a) { return sdk.Address.fromString(a).toScVal(); };
          var nativeSac = sdk.Asset.native().contractId(sdk.Networks.TESTNET);
          return invoke(sdk, server, 'create_trip', [
            addr(trader.publicKey()),
            addr(driver.publicKey()),
            sdk.xdr.ScVal.scvBytes(logger.rawPublicKey()),
            addr(nativeSac),
            sdk.nativeToScVal(BigInt(W.TOTAL_STROOPS), { type: 'i128' }),
            sdk.nativeToScVal(HOURS, { type: 'u32' }),
            sdk.nativeToScVal(40, { type: 'i32' }),   // 4.0°C threshold
            sdk.nativeToScVal(2500, { type: 'u32' })  // 25% grace, matches scene
          ], trader);
        })
        .then(function (create) {
          live = { sdk: sdk, server: server, trader: trader, driver: driver, logger: logger,
                   tripId: Number(create.value), seq: 0, queue: Promise.resolve(), failed: false };
          proofEvent({ type: 'locked', tripId: live.tripId, createTx: create.hash });
          // Hours the scene already settled while connecting join the queue now.
          state.settledReadings.forEach(function (entry) {
            proofEvent({ type: 'hour-pending', hour: entry.hour });
            queueLiveHour(entry.hour, entry.readings);
          });
          if (state.hour >= HOURS) { // scene finished while connecting
            live.queue.then(function () {
              if (live.failed) return;
              return readBackTrip().then(function () { proofEvent({ type: 'done' }); });
            }).catch(function () {});
          }
        });
    }).catch(function (err) {
      if (live) live.failed = true;
      proofEvent({ type: 'failed', error: String(err && err.message || err).slice(0, 120) });
    });
  }

  function queueLiveHour(hour, sceneReadings) {
    var mine = live;
    var readings = W.toContractReadings(sceneReadings);
    mine.queue = mine.queue.then(function () {
      if (live !== mine || mine.failed) return;
      var sdk = live.sdk;
      var batch = { tripId: String(live.tripId), hour: hour, seq: live.seq++, readings: readings };
      var canonical = W.canonicalBatch(batch);
      var signature = live.logger.sign(new TextEncoder().encode(canonical));
      var readingVal = function (r) {
        return sdk.xdr.ScVal.scvMap([
          new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol('minutes'), val: sdk.nativeToScVal(r.minutes, { type: 'u32' }) }),
          new sdk.xdr.ScMapEntry({ key: sdk.xdr.ScVal.scvSymbol('temp_c_x10'), val: sdk.nativeToScVal(r.tempCx10, { type: 'i32' }) })
        ]);
      };
      return invoke(sdk, live.server, 'submit_readings', [
        sdk.nativeToScVal(BigInt(live.tripId), { type: 'u64' }),
        sdk.nativeToScVal(hour, { type: 'u32' }),
        sdk.nativeToScVal(BigInt(batch.seq), { type: 'u64' }),
        sdk.xdr.ScVal.scvVec(readings.map(readingVal)),
        sdk.xdr.ScVal.scvBytes(signature)
      ], live.trader).then(function (out) {
        proofEvent({ type: 'hour-confirmed', hour: hour, tx: out.hash,
                     driverPaid: String(out.value[0]), traderRefunded: String(out.value[1]) });
        loggerState.textContent = 'hour ' + (hour + 1) + ' settled on testnet';
      });
    }).catch(function (err) {
      if (live === mine && !mine.failed) {
        mine.failed = true;
        proofEvent({ type: 'failed', error: String(err && err.message || err).slice(0, 120) });
      }
    });
  }

  function readBackTrip() {
    var sdk = live.sdk;
    return live.server.getAccount(live.trader.publicKey()).then(function (account) {
      var contract = new sdk.Contract(W.SHOWCASE_CONTRACT_ID);
      var tx = new sdk.TransactionBuilder(account, {
        fee: sdk.BASE_FEE, networkPassphrase: sdk.Networks.TESTNET
      }).addOperation(contract.call('get_trip', sdk.nativeToScVal(BigInt(live.tripId), { type: 'u64' })))
        .setTimeout(60).build();
      return live.server.simulateTransaction(tx);
    }).then(function (sim) {
      if (!sim.result || !sim.result.retval) return;
      var v = sdk.scValToNative(sim.result.retval);
      var status = Array.isArray(v.status) ? v.status[0] : v.status;
      proofEvent({ type: 'readback', readBack: {
        status: String(status),
        driverPaid: String(v.driver_paid),
        traderRefunded: String(v.trader_refunded),
        settledHours: Number(v.settled_hours)
      }});
    }).catch(function () { /* read-back is proof garnish; hashes already stand */ });
  }

  /* ---------- controls ---------- */
  startBtn.addEventListener('click', function () {
    if (state.running) return;
    state.running = true;
    state.settledReadings = [];
    startBtn.disabled = true; startBtn.textContent = 'Truck moving...';
    coolBtn.disabled = false;
    slicesEl.children[0].classList.add('live');
    hint.textContent = 'Now press "Driver switches off cooling" and watch the next slice.';
    state.timer = setInterval(tick, TICK_MS);
    if (window.ChillScene) ChillScene.setRunning(true);
    startLive();
  });

  // Wrap settleHour recording without changing scene behaviour.
  var baseSettleHour = settleHour;
  settleHour = function () {
    if (state.settledReadings && !live) {
      state.settledReadings.push({ hour: state.hour, readings: state.readings.slice() });
    }
    baseSettleHour();
  };

  coolBtn.addEventListener('click', function () {
    state.cooling = !state.cooling;
    coolBtn.classList.toggle('on', !state.cooling);
    coolBtn.textContent = state.cooling ? 'Driver switches off cooling' : 'Cooling is OFF. Switch it back on';
    hint.textContent = state.cooling
      ? 'Cooling back on. Cold slices resume paying the driver.'
      : 'Cooling off to save fuel. Temperature climbing. This hour is at risk.';
  });

  resetBtn.addEventListener('click', reset);
  reset();

  // Headless verification hook: lets scripts/ui-live-trip.mjs read proof
  // state after driving the real UI. Read-only, exposes no keys.
  window.__chillpay = { proof: function () { return proof; } };
})();
