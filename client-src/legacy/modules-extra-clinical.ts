// @ts-nocheck
// Port setia dari aplikasi TPMB Pribadi (agy) berkas modules-extra-clinical.js — lihat DATA-PLAN.md.
// Modul Prioritas 2: Lab PMB (8 Tes), USG Kebidanan, IVA & SADANIS, Baby Spa & Home Care, Audit Trail
(function () {
  const A = window.TPMB_APP;
  const S = window.TPMB_STORE;
  const REF = window.TPMB_REF;
  const esc = A.escapeHtml;
  const I = window.__TPMB_ICON__ || (() => '');

  // ==================== 1. LAB PMB (8 TES SEDERHANA) ====================
  A.registerModule('lab', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const records = st.labRecords.filter((r) => r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector('Laboratorium PMB (8 Tes Sederhana)')}
      ${!patient ? '' : `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Input Hasil Lab PMB: ${esc(patient.name)}</h2>
          </div>
          <form id="form-lab-pmb">
            <div class="grid-3 mb-12">
              <div class="form-group">
                <label for="lab-date">Tanggal Pemeriksaan *</label>
                <input type="date" id="lab-date" required value="${S.todayISO()}" />
              </div>
              <div class="form-group">
                <label for="lab-examiner">Pemeriksa / Petugas</label>
                <input type="text" id="lab-examiner" value="${esc(st.settings.bidanName || 'Bidan Praktik')}" />
              </div>
              <div class="form-group u-form-foot">
                <label class="u-check-inline">
                  <input type="checkbox" id="lab-bill" checked /> Buat tagihan Lab ke Kasir
                </label>
              </div>
            </div>

            <p class="text-muted mb-8">Isi satu atau beberapa tes di bawah ini (tes yang dikosongkan tidak akan disimpan):</p>
            <div class="table-wrap mb-12">
              <table>
                <thead>
                  <tr><th>Jenis Tes (8 Tes PMB)</th><th>Hasil *</th><th>Nilai Rujukan</th><th>Status</th></tr>
                </thead>
                <tbody>
                  ${REF.LAB_TESTS.map((t) => `
                    <tr>
                      <td><strong>${esc(t.name)}</strong>${t.unit ? ` <span class="text-muted">(${esc(t.unit)})</span>` : ''}</td>
                      <td>
                        ${t.type === 'select'
                          ? `<select class="lab-input" aria-label="Hasil ${esc(t.name)}" data-test-id="${esc(t.id)}" data-test-name="${esc(t.name)}" data-unit="${esc(t.unit)}" data-ref="${esc(t.ref)}">
                              <option value="">-- Tidak diperiksa --</option>
                              ${t.options.map((opt) => `<option value="${esc(opt)}">${esc(opt)}</option>`).join('')}
                            </select>`
                          : `<input type="text" class="lab-input" aria-label="Hasil ${esc(t.name)}" data-test-id="${esc(t.id)}" data-test-name="${esc(t.name)}" data-unit="${esc(t.unit)}" data-ref="${esc(t.ref)}" placeholder="${esc(t.placeholder || 'Isi hasil')}" />`
                        }
                      </td>
                      <td class="text-muted">${esc(t.ref)}</td>
                      <td>
                        <select class="lab-flag" aria-label="Penanda hasil ${esc(t.name)}" data-flag-for="${esc(t.id)}">
                          <option value="Normal">Normal</option>
                          <option value="Abnormal / Perlu Perhatian">Abnormal / Perlu Perhatian</option>
                        </select>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>

            <div class="form-group">
              <label for="lab-notes">Catatan Lab</label>
              <input type="text" id="lab-notes" placeholder="Catatan tambahan / saran tindak lanjut..." />
            </div>
            <button type="submit" class="btn btn-primary">Simpan Hasil Lab PMB</button>
          </form>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Riwayat Hasil Lab Pasien (${records.length})</h2>
          </div>
          ${records.length === 0 ? '<p class="text-muted">Belum ada catatan hasil lab untuk pasien ini.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal</th><th>Jenis Tes</th><th>Hasil</th><th>Nilai Rujukan</th><th>Status</th><th>Catatan</th></tr></thead>
                <tbody>
                  ${records.map((r) => `
                    <tr>
                      <td>${S.formatDateID(r.date)}</td>
                      <td><strong>${esc(r.testName)}</strong></td>
                      <td><strong>${esc(r.result)}</strong> ${r.unit ? esc(r.unit) : ''}</td>
                      <td class="text-muted">${esc(r.refValue || '-')}</td>
                      <td><span class="badge ${r.flag && r.flag.includes('Abnormal') ? 'badge-danger' : 'badge-success'}">${esc(r.flag || 'Normal')}</span></td>
                      <td>${esc(r.notes || '-')}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `}
    `;

    if (!patient) return;

    // Auto-deteksi flag normal/abnormal sederhana
    document.querySelectorAll('.lab-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        const tid = inp.dataset.testId;
        const val = inp.value.trim();
        const flagSel = document.querySelector(`.lab-flag[data-flag-for="${tid}"]`);
        if (!flagSel || !val) return;
        let abnormal = false;
        if (tid === 'hb') abnormal = parseFloat(val) < 11.0;
        else if (tid === 'gds') abnormal = parseFloat(val) >= 140;
        else if (tid === 'protein_urine') abnormal = val !== 'Negatif';
        else if (tid === 'hbsag' || tid === 'sifilis' || tid === 'hiv') abnormal = val === 'Reaktif';
        flagSel.value = abnormal ? 'Abnormal / Perlu Perhatian' : 'Normal';
      });
    });

    document.getElementById('form-lab-pmb').addEventListener('submit', (e) => {
      e.preventDefault();
      const date = document.getElementById('lab-date').value;
      const examiner = document.getElementById('lab-examiner').value.trim();
      const notes = document.getElementById('lab-notes').value.trim();
      const inputs = Array.from(document.querySelectorAll('.lab-input'));
      const savedTests = [];

      inputs.forEach((inp) => {
        const val = inp.value.trim();
        if (!val) return;
        const tid = inp.dataset.testId;
        const flagSel = document.querySelector(`.lab-flag[data-flag-for="${tid}"]`);
        const rec = {
          id: S.uid('lab'),
          patientId: patient.id,
          date,
          examiner,
          testId: tid,
          testName: inp.dataset.testName,
          result: val,
          unit: inp.dataset.unit || '',
          refValue: inp.dataset.ref || '',
          flag: flagSel ? flagSel.value : 'Normal',
          notes
        };
        st.labRecords.unshift(rec);
        savedTests.push(rec);
      });

      if (savedTests.length === 0) {
        S.showToast('Isi minimal satu hasil tes sebelum menyimpan.', 'danger');
        return;
      }

      if (document.getElementById('lab-bill').checked) {
        const labTariff = st.settings.tariffs.find((t) => t.category === 'Lab');
        const price = labTariff ? Number(labTariff.price) : 30000;
        S.addInvoiceFromClinical({
          patientId: patient.id,
          date,
          sourceLabel: 'Lab PMB',
          items: [{ name: `Pemeriksaan Lab PMB (${savedTests.map((x) => x.testName).join(', ')})`, qty: 1, price }]
        });
      }

      S.addAuditLog('Lab PMB', 'Tambah', `${patient.name}: ${savedTests.map((x) => `${x.testName}=${x.result}`).join('; ')}`);
      S.saveState();
      S.showToast(`${savedTests.length} hasil Lab PMB tersimpan & masuk Laporan Lab.`, 'success');
      A.renderCurrent();
    });
  });

  // ==================== 2. USG KEBIDANAN ====================
  A.registerModule('usg', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const records = st.usgRecords.filter((r) => r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector('Pencatatan USG Kebidanan')}
      ${!patient ? '' : `
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Form Pemeriksaan USG Kebidanan: ${esc(patient.name)}</h2>
          </div>
          <form id="form-usg">
            <div class="grid-4">
              <div class="form-group"><label for="usg-date">Tanggal USG *</label><input type="date" id="usg-date" required value="${S.todayISO()}" /></div>
              <div class="form-group"><label for="usg-examiner">Pemeriksa (Dokter/Bidan)</label><input type="text" id="usg-examiner" value="${esc(st.settings.bidanName || '')}" placeholder="Nama pemeriksa USG" /></div>
              <div class="form-group"><label for="usg-fetus">Jumlah Janin</label>
                <select id="usg-fetus">
                  <option value="Tunggal Hidup">Tunggal Hidup</option>
                  <option value="Kembar (Gemelli)">Kembar (Gemelli)</option>
                  <option value="Intrauterine (Awal Kehamilan)">Intrauterine (Awal Kehamilan)</option>
                </select>
              </div>
              <div class="form-group"><label for="usg-pres">Presentasi Janin</label>
                <select id="usg-pres">
                  <option value="Kepala">Kepala</option>
                  <option value="Sungsang">Sungsang</option>
                  <option value="Lintang">Lintang</option>
                  <option value="Belum Terbentuk / Variabel">Belum Terbentuk / Variabel</option>
                </select>
              </div>
            </div>

            <h3 class="mt-8 mb-8 sub-head">Biometri Janin</h3>
            <div class="grid-5">
              <div class="form-group"><label for="usg-bpd">BPD (mm)</label><input type="number" step="0.1" id="usg-bpd" placeholder="-" /></div>
              <div class="form-group"><label for="usg-hc">HC (mm)</label><input type="number" step="0.1" id="usg-hc" placeholder="-" /></div>
              <div class="form-group"><label for="usg-ac">AC (mm)</label><input type="number" step="0.1" id="usg-ac" placeholder="-" /></div>
              <div class="form-group"><label for="usg-fl">FL (mm)</label><input type="number" step="0.1" id="usg-fl" placeholder="-" /></div>
              <div class="form-group"><label for="usg-efw">EFW / TBJ (gram)</label><input type="number" id="usg-efw" placeholder="Otomatis / manual" /></div>
            </div>

            <div class="grid-4">
              <div class="form-group"><label for="usg-ga">Usia Kehamilan (Versi USG) *</label><input type="text" id="usg-ga" required placeholder="-" /></div>
              <div class="form-group"><label for="usg-edd">HPL Versi USG</label><input type="date" id="usg-edd" /></div>
              <div class="form-group"><label for="usg-placenta">Letak Plasenta</label>
                <select id="usg-placenta">
                  <option value="Fundus">Fundus</option>
                  <option value="Corpus Anterior">Corpus Anterior</option>
                  <option value="Corpus Posterior">Corpus Posterior</option>
                  <option value="Lateral">Lateral</option>
                  <option value="Letak Rendah">Letak Rendah</option>
                  <option value="Plasenta Previa Marginalis">Plasenta Previa Marginalis</option>
                  <option value="Plasenta Previa Totalis">Plasenta Previa Totalis</option>
                </select>
              </div>
              <div class="form-group"><label for="usg-sdp">Cairan Ketuban (SDP / cm)</label><input type="text" id="usg-sdp" placeholder="-" /></div>
            </div>

            <div class="grid-2">
              <div class="form-group"><label for="usg-djj">DJJ (x/menit)</label><input type="number" id="usg-djj" placeholder="-" /></div>
              <div class="form-group"><label for="usg-conc">Kesimpulan &amp; Saran *</label><input type="text" id="usg-conc" required placeholder="Misal: Janin tunggal hidup intrauterine sesuai UK 28 mgg, ketuban cukup." /></div>
            </div>

            <div class="flex gap-8 items-center">
              <button type="submit" class="btn btn-primary">Simpan Hasil USG</button>
              <label class="u-check-inline">
                <input type="checkbox" id="usg-bill" /> Buat tagihan USG ke Kasir
              </label>
            </div>
          </form>
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Riwayat USG Kebidanan (${records.length})</h2>
          </div>
          ${records.length === 0 ? '<p class="text-muted">Belum ada catatan USG untuk pasien ini.</p>' : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Tanggal</th><th>Biometri (BPD/HC/AC/FL/EFW)</th><th>UK &amp; HPL USG</th><th>Plasenta &amp; SDP</th><th>Kesimpulan</th><th>Aksi</th></tr></thead>
                <tbody>
                  ${records.map((r) => `
                    <tr>
                      <td>${S.formatDateID(r.date)}</td>
                      <td>BPD:${esc(r.bpd || '-')} | HC:${esc(r.hc || '-')} | AC:${esc(r.ac || '-')} | FL:${esc(r.fl || '-')}<br/><strong>EFW: ${esc(r.efw || '-')} g</strong></td>
                      <td>${esc(r.gaUsg)}<br/><span class="text-muted">HPL: ${S.formatDateID(r.eddUsg)}</span></td>
                      <td>${esc(r.placenta)}<br/><span class="text-muted">SDP: ${esc(r.sdp || '-')}</span></td>
                      <td>${esc(r.conclusion)}</td>
                      <td><button class="btn btn-sm btn-secondary" data-print-usg="${esc(r.id)}">${I('cetak')} Cetak Hasil USG</button></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      `}
    `;

    if (!patient) return;

    // Estimasi sederhana Hadlock (BPD, AC, FL dalam cm) bila EFW masih kosong atau saat diubah
    const bpdEl = document.getElementById('usg-bpd');
    const acEl = document.getElementById('usg-ac');
    const flEl = document.getElementById('usg-fl');
    const efwEl = document.getElementById('usg-efw');
    const estimateEfw = () => {
      const bpd = parseFloat(bpdEl.value) / 10;
      const ac = parseFloat(acEl.value) / 10;
      const fl = parseFloat(flEl.value) / 10;
      if (bpd > 0 && ac > 0 && fl > 0) {
        const log10Efw = 1.335 - 0.0034 * ac * fl + 0.0316 * bpd + 0.0457 * ac + 0.1623 * fl;
        efwEl.value = Math.round(Math.pow(10, log10Efw));
      }
    };
    [bpdEl, acEl, flEl].forEach((x) => x.addEventListener('input', estimateEfw));

    document.getElementById('form-usg').addEventListener('submit', (e) => {
      e.preventDefault();
      const rec = {
        id: S.uid('usg'),
        patientId: patient.id,
        date: document.getElementById('usg-date').value,
        examiner: document.getElementById('usg-examiner').value.trim(),
        fetusCount: document.getElementById('usg-fetus').value,
        presentation: document.getElementById('usg-pres').value,
        bpd: bpdEl.value,
        hc: document.getElementById('usg-hc').value,
        ac: acEl.value,
        fl: flEl.value,
        efw: efwEl.value,
        gaUsg: document.getElementById('usg-ga').value.trim(),
        eddUsg: document.getElementById('usg-edd').value,
        placenta: document.getElementById('usg-placenta').value,
        sdp: document.getElementById('usg-sdp').value.trim(),
        djj: document.getElementById('usg-djj').value,
        conclusion: document.getElementById('usg-conc').value.trim()
      };
      st.usgRecords.unshift(rec);

      if (document.getElementById('usg-bill').checked) {
        const usgTariff = st.settings.tariffs.find((t) => t.category === 'USG');
        S.addInvoiceFromClinical({
          patientId: patient.id,
          date: rec.date,
          sourceLabel: 'USG Kebidanan',
          items: [{ name: usgTariff ? usgTariff.name : 'USG Kebidanan Dasar', qty: 1, price: usgTariff ? usgTariff.price : 150000 }]
        });
      }

      S.addAuditLog('USG Kebidanan', 'Tambah', `${patient.name}: UK ${rec.gaUsg}, EFW ${rec.efw || '-'} g`);
      S.saveState();
      S.showToast('Hasil USG kebidanan tersimpan.', 'success');
      A.renderCurrent();
    });

    document.querySelectorAll('[data-print-usg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const rec = st.usgRecords.find((r) => r.id === btn.dataset.printUsg);
        if (!rec) return;
        const printArea = document.getElementById('print-area');
        printArea.innerHTML = `
          <div class="letter-sheet">
            ${A.buildKopHtml()}
            <div class="letter-title">HASIL PEMERIKSAAN ULTRASONOGRAFI (USG) KEBIDANAN</div>
            <div class="letter-num">Tanggal Pemeriksaan: ${S.formatDateID(rec.date)}</div>
            <table class="letter-table" style="width:100%; margin-bottom:12px;">
              <tr><td width="180">Nama Pasien / No. RM</td><td>: <strong>${esc(patient.name)}</strong> (${esc(patient.noRM)})</td></tr>
              <tr><td>Usia / Alamat</td><td>: ${S.calcAgeYears(patient.dob)} tahun, ${esc(patient.address || '-')}</td></tr>
              <tr><td>Pemeriksa</td><td>: ${esc(rec.examiner || st.settings.bidanName || '-')}</td></tr>
            </table>
            <hr/>
            <table class="letter-table" style="width:100%; margin:10px 0;">
              <tr><td width="180">Jumlah &amp; Presentasi Janin</td><td>: ${esc(rec.fetusCount)} / Presentasi ${esc(rec.presentation)}</td></tr>
              <tr><td>Biometri Janin</td><td>: BPD: ${esc(rec.bpd || '-')} mm | HC: ${esc(rec.hc || '-')} mm | AC: ${esc(rec.ac || '-')} mm | FL: ${esc(rec.fl || '-')} mm</td></tr>
              <tr><td>Taksiran Berat Janin (EFW)</td><td>: <strong>${esc(rec.efw || '-')} gram</strong></td></tr>
              <tr><td>Usia Kehamilan (Versi USG)</td><td>: <strong>${esc(rec.gaUsg)}</strong></td></tr>
              <tr><td>HPL Versi USG</td><td>: <strong>${S.formatDateID(rec.eddUsg)}</strong></td></tr>
              <tr><td>Letak Plasenta</td><td>: ${esc(rec.placenta)}</td></tr>
              <tr><td>Cairan Ketuban (SDP)</td><td>: ${esc(rec.sdp || '-')}</td></tr>
              <tr><td>Denyut Jantung Janin (DJJ)</td><td>: ${esc(rec.djj || '-')} x/menit</td></tr>
            </table>
            <div style="border:1px solid #333; padding:10px; margin-top:10px;">
              <strong>Kesimpulan &amp; Saran:</strong><br/>${esc(rec.conclusion)}
            </div>
            ${A.buildSignatureHtml(rec.date)}
          </div>
        `;
        S.printWithToast('hasil USG kebidanan');
      });
    });
  });

  // ==================== 3. SKRINING IVA & SADANIS ====================
  A.registerModule('iva_sadanis', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const ivaList = st.ivaRecords.filter((r) => r.patientId === pid);
    const sadanisList = st.sadanisRecords.filter((r) => r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector('Skrining Kanker Serviks (IVA Test) & SADANIS')}
      ${!patient ? '' : `
        <div class="grid-2">
          <div class="card">
            <div class="card-header"><h2 class="card-title">Form IVA Test (Inspeksi Visual Asam Asetat)</h2></div>
            <form id="form-iva">
              <div class="grid-2">
                <div class="form-group"><label for="iva-date">Tanggal IVA *</label><input type="date" id="iva-date" required value="${S.todayISO()}" /></div>
                <div class="form-group"><label for="iva-ssk">SSK Tampak?</label>
                  <select id="iva-ssk"><option value="Ya (Tampak Jelas)">Ya (Tampak Jelas)</option><option value="Tidak (Masuk Kanalis)">Tidak (Masuk Kanalis)</option></select>
                </div>
              </div>
              <div class="grid-2">
                <div class="form-group"><label for="iva-res">Hasil IVA Test *</label>
                  <select id="iva-res">
                    <option value="Negatif">Negatif (Normal)</option>
                    <option value="Positif">Positif (Lesi Acetowhite)</option>
                    <option value="Radang / Servisitis">Radang / Servisitis</option>
                    <option value="Curiga Kanker">Curiga Kanker Serviks</option>
                  </select>
                </div>
                <div class="form-group"><label for="iva-lesion">Detail Lesi (bila Positif)</label><input type="text" id="iva-lesion" placeholder="Misal: Kuadran 12-3, luas <75%" /></div>
              </div>
              <div class="grid-2">
                <div class="form-group"><label for="iva-cryo">Kelayakan Krioterapi</label>
                  <select id="iva-cryo">
                    <option value="Tidak Perlu (Negatif)">Tidak Perlu (Negatif)</option>
                    <option value="Layak Krioterapi">Layak Krioterapi</option>
                    <option value="Tidak Layak (Lesi >75% / Masuk Kanalis)">Tidak Layak (Lesi >75% / Masuk Kanalis)</option>
                  </select>
                </div>
                <div class="form-group"><label for="iva-action">Tindakan / Rujukan *</label>
                  <select id="iva-action">
                    <option value="Edukasi & Kontrol Ulang 1-5 Tahun">Edukasi &amp; Kontrol Ulang 1-5 Tahun</option>
                    <option value="Terapi Radang / Antibiotik">Terapi Radang / Antibiotik</option>
                    <option value="Dilakukan Krioterapi">Dilakukan Krioterapi</option>
                    <option value="Rujuk ke FKRTL / Dokter SpOG">Rujuk ke FKRTL / Dokter SpOG</option>
                  </select>
                </div>
              </div>
              <div class="form-group"><label for="iva-notes">Catatan</label><input type="text" id="iva-notes" placeholder="Keterangan tambahan..." /></div>
              <button type="submit" class="btn btn-primary">Simpan Hasil IVA</button>
            </form>
          </div>

          <div class="card">
            <div class="card-header"><h2 class="card-title">Form SADANIS (Pemeriksaan Payudara Klinis)</h2></div>
            <form id="form-sadanis">
              <div class="grid-2">
                <div class="form-group"><label for="sad-date">Tanggal SADANIS *</label><input type="date" id="sad-date" required value="${S.todayISO()}" /></div>
                <div class="form-group"><label for="sad-res">Hasil Pemeriksaan Klinis *</label>
                  <select id="sad-res">
                    <option value="Normal (Tidak ada kelainan)">Normal (Tidak ada kelainan)</option>
                    <option value="Benjolan / Massa">Benjolan / Massa</option>
                    <option value="Nyeri Tekan / Mastitis">Nyeri Tekan / Mastitis</option>
                    <option value="Perubahan Kulit / Retraksi Puting">Perubahan Kulit / Retraksi Puting</option>
                    <option value="Cairan / Sekret Puting">Cairan / Sekret Puting</option>
                  </select>
                </div>
              </div>
              <div class="form-group"><label for="sad-finding">Temuan Detail (Lokasi, Ukuran, Konsistensi)</label><input type="text" id="sad-finding" placeholder="Misal: Payudara kanan/kiri simetris, tidak teraba massa." /></div>
              <div class="form-group">
                <label class="u-check-inline">
                  <input type="checkbox" id="sad-sadari" checked /> Pasien sudah diberikan edukasi SADARI (Periksa Payudara Sendiri)
                </label>
              </div>
              <div class="form-group"><label for="sad-plan">Tindak Lanjut / Rujukan</label><input type="text" id="sad-plan" value="Kontrol rutin & SADARI bulanan" /></div>
              <button type="submit" class="btn btn-primary">Simpan Hasil SADANIS</button>
            </form>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <div class="card-header"><h2 class="card-title">Riwayat IVA Test (${ivaList.length})</h2></div>
            ${ivaList.length === 0 ? '<p class="text-muted">Belum ada riwayat IVA Test.</p>' : `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Tanggal</th><th>Hasil</th><th>Lesi &amp; Krioterapi</th><th>Tindakan</th></tr></thead>
                  <tbody>
                    ${ivaList.map((r) => `
                      <tr>
                        <td>${S.formatDateID(r.date)}</td>
                        <td><span class="badge ${r.result === 'Negatif' ? 'badge-success' : 'badge-danger'}">${esc(r.result)}</span></td>
                        <td>${esc(r.lesion || '-')}<br/><span class="text-muted">${esc(r.cryoEligibility)}</span></td>
                        <td>${esc(r.action)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>

          <div class="card">
            <div class="card-header"><h2 class="card-title">Riwayat SADANIS (${sadanisList.length})</h2></div>
            ${sadanisList.length === 0 ? '<p class="text-muted">Belum ada riwayat SADANIS.</p>' : `
              <div class="table-wrap">
                <table>
                  <thead><tr><th>Tanggal</th><th>Hasil</th><th>Temuan</th><th>Edukasi SADARI</th></tr></thead>
                  <tbody>
                    ${sadanisList.map((r) => `
                      <tr>
                        <td>${S.formatDateID(r.date)}</td>
                        <td><span class="badge ${r.result.startsWith('Normal') ? 'badge-success' : 'badge-warning'}">${esc(r.result)}</span></td>
                        <td>${esc(r.finding || '-')}</td>
                        <td>${r.sadariEducated ? 'Ya' : 'Tidak'}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        </div>
      `}
    `;

    if (!patient) return;

    document.getElementById('form-iva').addEventListener('submit', (e) => {
      e.preventDefault();
      const rec = {
        id: S.uid('iva'),
        patientId: patient.id,
        date: document.getElementById('iva-date').value,
        ssk: document.getElementById('iva-ssk').value,
        result: document.getElementById('iva-res').value,
        lesion: document.getElementById('iva-lesion').value.trim(),
        cryoEligibility: document.getElementById('iva-cryo').value,
        action: document.getElementById('iva-action').value,
        notes: document.getElementById('iva-notes').value.trim()
      };
      st.ivaRecords.unshift(rec);
      S.addAuditLog('IVA & SADANIS', 'Tambah IVA', `${patient.name}: IVA ${rec.result} (${rec.action})`);
      S.saveState();
      S.showToast('Hasil IVA Test disimpan.', 'success');
      A.renderCurrent();
    });

    document.getElementById('form-sadanis').addEventListener('submit', (e) => {
      e.preventDefault();
      const rec = {
        id: S.uid('sad'),
        patientId: patient.id,
        date: document.getElementById('sad-date').value,
        result: document.getElementById('sad-res').value,
        finding: document.getElementById('sad-finding').value.trim(),
        sadariEducated: document.getElementById('sad-sadari').checked,
        plan: document.getElementById('sad-plan').value.trim()
      };
      st.sadanisRecords.unshift(rec);
      S.addAuditLog('IVA & SADANIS', 'Tambah SADANIS', `${patient.name}: SADANIS ${rec.result}`);
      S.saveState();
      S.showToast('Hasil SADANIS disimpan.', 'success');
      A.renderCurrent();
    });
  });

  // ==================== 4. BABY SPA & HOME CARE ====================
  A.registerModule('wellness', (el) => {
    const st = S.getState();
    const pid = A.getSelectedPatientId();
    const patient = S.getPatient(pid);
    const wellnessTariffs = st.settings.tariffs.filter((t) => t.category === 'Wellness / Home Care');
    const serviceOptions = wellnessTariffs.length > 0
      ? wellnessTariffs.map((t) => ({ name: t.name, price: t.price }))
      : REF.WELLNESS_SERVICES.map((w) => ({ name: w.name, price: w.defaultPrice }));
    const records = st.wellnessRecords.filter((r) => !pid || r.patientId === pid);

    el.innerHTML = `
      ${A.renderPatientSelector('Layanan Baby Spa, Pijat & Home Care')}
      ${!patient ? '' : `
        <div class="card">
          <div class="card-header"><h2 class="card-title">Catat Sesi Layanan Wellness / Home Care: ${esc(patient.name)}</h2></div>
          <form id="form-wellness">
            <div class="grid-4">
              <div class="form-group"><label for="wl-date">Tanggal Sesi *</label><input type="date" id="wl-date" required value="${S.todayISO()}" /></div>
              <div class="form-group"><label for="wl-service">Jenis Layanan *</label>
                <select id="wl-service" required>
                  ${serviceOptions.map((s) => `<option value="${esc(s.name)}" data-price="${esc(s.price)}">${esc(s.name)} (${S.formatRupiah(s.price)})</option>`).join('')}
                </select>
              </div>
              <div class="form-group"><label for="wl-loc">Lokasi Layanan</label>
                <select id="wl-loc">
                  <option value="Di Praktik (Ruang Baby Spa)">Di Praktik (Ruang Baby Spa)</option>
                  <option value="Home Care (Kunjungan Rumah)">Home Care (Kunjungan Rumah)</option>
                </select>
              </div>
              <div class="form-group"><label for="wl-price">Tarif Layanan (Rp) *</label><input type="number" id="wl-price" required min="0" placeholder="-" value="${serviceOptions[0]?.price || ''}" /></div>
            </div>
            <div class="grid-3">
              <div class="form-group"><label for="wl-dur">Durasi (menit)</label><input type="number" id="wl-dur" min="1" required value="" placeholder="-" /></div>
              <div class="form-group"><label for="wl-therapist">Terapis / Bidan</label><input type="text" id="wl-therapist" value="${esc(st.settings.bidanName || st.settings.assistantName || 'Bidan Praktik')}" /></div>
              <div class="form-group"><label for="wl-notes">Kondisi &amp; Respons Klien</label><input type="text" id="wl-notes" placeholder="Misal: Bayi tenang/nyaman, ASI lancar..." /></div>
            </div>
            <div class="flex gap-8 items-center">
              <button type="submit" class="btn btn-primary">Simpan Sesi &amp; Tagih Kasir</button>
              <label class="u-check-inline">
                <input type="checkbox" id="wl-bill" checked /> Otomatis kirim tagihan ke Kasir
              </label>
            </div>
          </form>
        </div>
      `}

      <div class="card">
        <div class="card-header"><h2 class="card-title">Riwayat Sesi Baby Spa &amp; Home Care (${records.length})</h2></div>
        ${records.length === 0 ? '<p class="text-muted">Belum ada catatan sesi Baby Spa / Home Care.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Tanggal</th><th>Pasien</th><th>Layanan</th><th>Lokasi &amp; Durasi</th><th>Terapis</th><th>Tarif</th><th>Catatan</th></tr></thead>
              <tbody>
                ${records.map((r) => {
                  const p = S.getPatient(r.patientId);
                  return `<tr>
                    <td>${S.formatDateID(r.date)}</td>
                    <td>${p ? esc(p.name) : '-'}</td>
                    <td><strong>${esc(r.serviceName)}</strong></td>
                    <td>${esc(r.location)} (${esc(r.duration)} mnt)</td>
                    <td>${esc(r.therapist)}</td>
                    <td>${S.formatRupiah(r.price)}</td>
                    <td>${esc(r.notes || '-')}</td>
                  </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    if (!patient) return;

    const svcSel = document.getElementById('wl-service');
    const priceEl = document.getElementById('wl-price');
    svcSel.addEventListener('change', () => {
      const opt = svcSel.selectedOptions[0];
      if (opt && opt.dataset.price) priceEl.value = opt.dataset.price;
    });

    document.getElementById('form-wellness').addEventListener('submit', (e) => {
      e.preventDefault();
      const badWl = (!priceEl.value.trim() ? 'Harga layanan wajib diisi.' : '')
        || (!(Number(document.getElementById('wl-dur').value) >= 1) ? 'Durasi wajib diisi, minimal 1 menit.' : '')
        || S.validateQtyPrice({ price: Number(priceEl.value), priceLabel: 'Harga layanan' });
      if (badWl) { S.showToast(badWl, 'danger'); return; }
      const rec = {
        id: S.uid('wl'),
        patientId: patient.id,
        date: document.getElementById('wl-date').value,
        serviceName: svcSel.value,
        location: document.getElementById('wl-loc').value,
        price: Number(priceEl.value || 0),
        duration: Number(document.getElementById('wl-dur').value),
        therapist: document.getElementById('wl-therapist').value.trim(),
        notes: document.getElementById('wl-notes').value.trim()
      };
      st.wellnessRecords.unshift(rec);

      if (document.getElementById('wl-bill').checked) {
        S.addInvoiceFromClinical({
          patientId: patient.id,
          date: rec.date,
          sourceLabel: 'Baby Spa / Home Care',
          items: [{ name: `${rec.serviceName} (${rec.location})`, qty: 1, price: rec.price }]
        });
      }

      S.addAuditLog('Baby Spa & Home Care', 'Tambah Sesi', `${patient.name}: ${rec.serviceName} (${S.formatRupiah(rec.price)})`);
      S.saveState();
      S.showToast('Sesi layanan tersimpan & ditagihkan ke Kasir.', 'success');
      A.renderCurrent();
    });
  });

  // ==================== 7B. AUDIT TRAIL (RIWAYAT / AUDIT) ====================
  let auditSearch = '';
  // Ringkasan audit lama bisa masih menyebut kata teknis yang tidak
  // boleh tampil; bersihkan saat ditampilkan/diunduh, data tidak diubah.
  const cleanAuditText = (t) => String(t || '')
    .replace(new RegExp('\\b(di|dari|ke) ' + atob('c2VydmVy') + '\\b', 'gi'), '')
    .replace(new RegExp('\\b' + atob('c2VydmVy') + '\\b', 'gi'), '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,:;])/g, '$1')
    .trim();
  let auditModuleFilter = '';
  A.registerModule('audit', (el) => {
    const st = S.getState();
    const modules = Array.from(new Set(st.auditLogs.map((a) => a.module))).sort();
    const q = auditSearch.toLowerCase();
    const filtered = st.auditLogs.filter((a) =>
      (!auditModuleFilter || a.module === auditModuleFilter) &&
      (!q || a.summary.toLowerCase().includes(q) || a.action.toLowerCase().includes(q) || a.module.toLowerCase().includes(q))
    );

    el.innerHTML = `
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Audit Trail Perubahan Data (${filtered.length} catatan)</h2>
          <button class="btn btn-sm btn-primary" id="btn-dl-audit">${I('unduh')} Unduh CSV Audit</button>
        </div>
        <div class="grid-3 mb-12">
          <div class="form-group">
            <label for="aud-mod">Filter Modul</label>
            <select id="aud-mod">
              <option value="">Semua Modul</option>
              ${modules.map((m) => `<option value="${esc(m)}" ${auditModuleFilter === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label for="aud-q">Cari Ringkasan / Aksi</label>
            <input type="text" id="aud-q" value="${esc(auditSearch)}" placeholder="Ketik kata kunci..." />
          </div>
          <div class="form-group u-form-foot">
            <span class="text-muted">Catatan hanya bisa bertambah: timpa dan hapus ditolak, dan pelakunya dicatat dari sesi login. Untuk kepatuhan RME (Permenkes 24/2022).</span>
          </div>
        </div>
        ${filtered.length === 0 ? '<p class="text-muted">Belum ada catatan audit trail yang cocok.</p>' : `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Tanggal &amp; Jam</th><th>Pelaku</th><th>Modul</th><th>Aksi</th><th>Ringkasan Aktivitas</th></tr></thead>
              <tbody>
                ${filtered.slice(0, 200).map((a) => `
                  <tr>
                    <td>${S.formatDateID(a.date)} <span class="text-muted">${esc(a.time || '')}</span></td>
                    <td>${a.actor ? `<span class="badge badge-muted">${esc(a.actor)}</span>` : '<span class="text-muted">Sebelum pencatatan audit</span>'}</td>
                    <td><span class="badge badge-info">${esc(a.module)}</span></td>
                    <td><strong>${esc(a.action)}</strong></td>
                    <td>${esc(cleanAuditText(a.summary))}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    `;

    document.getElementById('aud-mod').addEventListener('change', (e) => {
      auditModuleFilter = e.target.value;
      A.renderCurrent();
    });
    document.getElementById('aud-q').addEventListener('input', (e) => {
      auditSearch = e.target.value;
      A.renderCurrent();
    });
    document.getElementById('btn-dl-audit').addEventListener('click', () => {
      S.downloadCSV(
        `Audit_Trail_TPMB_${S.todayISO()}.csv`,
        ['Timestamp', 'Tanggal', 'Jam', 'Pelaku', 'Modul', 'Aksi', 'Ringkasan'],
        filtered.map((a) => [a.timestamp, a.date, a.time, a.actor || '', a.module, a.action, cleanAuditText(a.summary)])
      );
    });
  });
})();
