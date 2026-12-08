document.addEventListener('DOMContentLoaded', async () => {
    const board = document.getElementById('transport-board');
    if (!board) return;
    const status = document.getElementById('transport-status');
    const content = document.getElementById('transport-content');
    const token = sessionStorage.getItem('loadpool_api_token');
    if (!token || !window.LOADPOOL_API_BASE) {
        status.textContent = 'Vui lòng đăng nhập tài khoản để sử dụng chức năng này.';
        const link = document.createElement('a'); link.href = 'login.html'; link.textContent = 'Đăng nhập'; status.append(' ', link);
        return;
    }
    async function request(path, options = {}) {
        const response = await fetch(window.LOADPOOL_API_BASE + path, {
            ...options, headers: { Authorization: 'Bearer ' + token, ...(options.body ? { 'Content-Type': 'application/json' } : {}) }
        });
        if (response.status === 401) {
            sessionStorage.removeItem('loadpool_api_token');
            sessionStorage.removeItem('loadpool_demo_role');
            location.href = 'login.html?session=expired';
            throw new Error('Phiên đăng nhập đã hết hạn.');
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Không thể thực hiện yêu cầu.');
        return data;
    }
    const fieldNames = { origin: 'Nơi gửi', destination: 'Nơi nhận', crop: 'Loại nông sản', storage: 'Cách bảo quản', capacityKg: 'Số kg còn trống', departureAt: 'Giờ khởi hành' };
    function addField(form, name, type = 'text') {
        const label = document.createElement('label'); label.textContent = fieldNames[name];
        const input = document.createElement('input'); input.name = name; input.type = type; input.required = true; input.className = 'form-control';
        if (type === 'number') { input.min = '1'; input.max = '100000'; input.step = '1'; }
        label.append(input); form.append(label);
    }
    function text(tag, value, className = '') {
        const element = document.createElement(tag); element.textContent = value; element.className = className; return element;
    }
    try {
        const { user } = await request('/api/auth/me');
        let voiceDraft = {};
        if (board.dataset.view === 'book' && user.role === 'farmer') {
            const panel = document.createElement('section'); panel.className = 'transport-panel';
            panel.append(text('h2', 'Nhập yêu cầu bằng giọng nói', 'h5 fw-bold'));
            panel.append(text('p', 'Bản ghi được gửi tới dịch vụ nhận dạng và phân tích. Kiểm tra lại mọi thông tin trước khi đặt.'));
            const start = text('button', 'Bắt đầu ghi âm', 'btn btn-outline-success me-2'); start.type = 'button';
            const stop = text('button', 'Dừng và phân tích', 'btn btn-success'); stop.type = 'button'; stop.disabled = true;
            const output = document.createElement('p'); output.setAttribute('role', 'status');
            panel.append(start, stop, output); content.append(panel);
            let recorder, stream, chunks = [], recordingTimer;
            start.addEventListener('click', async () => {
                try {
                    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('Trình duyệt chưa hỗ trợ ghi âm.');
                    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    recorder = new MediaRecorder(stream); chunks = [];
                    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
                    recorder.start(); start.disabled = true; stop.disabled = false; output.textContent = 'Đang ghi âm…';
                    recordingTimer = setTimeout(() => { if (recorder.state === 'recording') stop.click(); }, 60000);
                } catch (error) { if (stream) stream.getTracks().forEach(track => track.stop()); output.textContent = error.message || 'Không thể dùng micro.'; }
            });
            stop.addEventListener('click', () => {
                if (!recorder || recorder.state !== 'recording') return;
                clearTimeout(recordingTimer);
                stop.disabled = true; output.textContent = 'Đang xử lý…';
                recorder.onstop = async () => {
                    stream.getTracks().forEach(track => track.stop());
                    try {
                        const blob = new Blob(chunks, { type: recorder.mimeType.split(';')[0] });
                        if (blob.size > 4 * 1024 * 1024) throw new Error('Bản ghi quá dài. Vui lòng thử bản ngắn hơn.');
                        const response = await fetch(window.LOADPOOL_API_BASE + '/api/assist/voice', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': blob.type }, body: blob });
                        const result = await response.json();
                        if (!response.ok) throw new Error(result.error || 'Không thể xử lý bản ghi.');
                        voiceDraft = result.draft;
                        output.textContent = 'Bạn đã nói: ' + result.transcript + '. Hãy kiểm tra và sửa thông tin trước khi đặt.';
                        await refresh();
                    } catch (error) { output.textContent = error.message || 'Không thể xử lý bản ghi.'; }
                    finally { start.disabled = false; }
                };
                recorder.stop();
            });
            window.addEventListener('pagehide', () => {
                clearTimeout(recordingTimer);
                if (stream) stream.getTracks().forEach(track => track.stop());
            });
        }
        if (board.dataset.view === 'driver' && user.role === 'driver') {
            const verification = document.createElement('section');
            verification.className = 'transport-panel';
            verification.append(text('h2', 'Xác minh tài xế', 'h5 fw-bold'));
            const verificationStatus = text('p', 'Đang kiểm tra trạng thái…');
            verificationStatus.setAttribute('role', 'status');
            verification.append(verificationStatus);
            content.append(verification);
            async function showVerification() {
                const result = await request('/api/driver-verification');
                verificationStatus.textContent = result.status === 'pending'
                    ? 'Đã ghi nhận yêu cầu. Tiêu chí và quy trình duyệt đang được xây dựng.'
                    : 'Bạn chưa gửi yêu cầu xác minh. Quy trình và giấy tờ cần thiết sẽ được thông báo sau.';
                if (result.status === 'not_requested') {
                    const button = text('button', 'Đăng ký chờ xác minh', 'btn btn-outline-success');
                    button.type = 'button'; verification.append(button);
                    button.addEventListener('click', async () => {
                        button.disabled = true;
                        try { await request('/api/driver-verification', { method: 'POST', body: '{}' }); button.remove(); await showVerification(); }
                        catch (error) { verificationStatus.textContent = error.message; button.disabled = false; }
                    });
                }
            }
            try { await showVerification(); } catch (error) { verificationStatus.textContent = error.message; }
            const panel = document.createElement('section'); panel.className = 'transport-panel';
            const form = document.createElement('form'); const grid = document.createElement('div'); grid.className = 'transport-fields';
            for (const key of ['origin', 'destination', 'crop', 'storage']) addField(grid, key);
            addField(grid, 'capacityKg', 'number'); addField(grid, 'departureAt', 'datetime-local');
            const submit = text('button', 'Đăng chuyến', 'btn btn-success mt-3'); submit.type = 'submit';
            form.append(grid, submit); panel.append(form); content.append(panel);
            const distance = text('button', 'Tính quãng đường', 'btn btn-outline-success mt-3 ms-2'); distance.type = 'button';
            const distanceResult = document.createElement('p'); distanceResult.setAttribute('role', 'status'); form.append(distance, distanceResult);
            distance.addEventListener('click', async () => {
                distance.disabled = true;
                try {
                    const result = await request('/api/assist/distance', { method: 'POST', body: JSON.stringify({ origin: form.elements.origin.value, destination: form.elements.destination.value }) });
                    distanceResult.textContent = 'Quãng đường ước tính: ' + (result.distanceMeters / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' km.';
                } catch (error) { distanceResult.textContent = error.message; } finally { distance.disabled = false; }
            });
            form.addEventListener('submit', async event => {
                event.preventDefault(); submit.disabled = true;
                const data = Object.fromEntries(new FormData(form)); data.capacityKg = Number(data.capacityKg);
                try {
                    data.departureAt = new Date(data.departureAt).toISOString();
                    await request('/api/trips', { method: 'POST', body: JSON.stringify(data) });
                    form.reset();
                    try { await refresh(); status.textContent = 'Đã đăng chuyến.'; }
                    catch { status.textContent = 'Đã đăng chuyến nhưng chưa tải lại được danh sách. Hãy chọn Cập nhật danh sách.'; }
                } catch (error) {
                    status.textContent = error instanceof TypeError ? 'Mất kết nối. Hãy kiểm tra danh sách chuyến trước khi đăng lại.' : error.message;
                } finally { submit.disabled = false; }
            });
        }
        let search = {};
        if (board.dataset.view === 'book') {
            const panel = document.createElement('section'); panel.className = 'transport-panel';
            const form = document.createElement('form'); const grid = document.createElement('div'); grid.className = 'transport-fields';
            for (const key of ['origin', 'destination', 'crop', 'storage']) {
                addField(grid, key); grid.lastChild.querySelector('input').required = false;
            }
            const dateLabel = document.createElement('label'); dateLabel.textContent = 'Ngày khởi hành';
            const dateInput = document.createElement('input'); dateInput.type = 'date'; dateInput.name = 'departureDate'; dateInput.className = 'form-control'; dateLabel.append(dateInput); grid.append(dateLabel);
            const weightLabel = document.createElement('label'); weightLabel.textContent = 'Số kg cần gửi';
            const weightInput = document.createElement('input'); weightInput.type = 'number'; weightInput.min = '1'; weightInput.step = '1'; weightInput.name = 'quantityKg'; weightInput.className = 'form-control'; weightLabel.append(weightInput); grid.append(weightLabel);
            const submit = text('button', 'Tìm chuyến', 'btn btn-success mt-3'); submit.type = 'submit';
            form.append(grid, submit); panel.append(form); content.append(panel);
            form.addEventListener('submit', async event => {
                event.preventDefault(); search = Object.fromEntries(new FormData(form));
                try { await refresh(); } catch (error) { status.textContent = error.message; }
            });
        }
        const reload = text('button', 'Cập nhật danh sách', 'btn btn-outline-success mb-2');
        reload.type = 'button';
        reload.addEventListener('click', async () => {
            reload.disabled = true;
            try { await refresh(); } catch { status.textContent = 'Không thể tải danh sách. Vui lòng kiểm tra kết nối và thử lại.'; }
            finally { reload.disabled = false; }
        });
        content.append(reload);
        const list = document.createElement('div'); content.append(list);
        let latestRefresh = 0;
        async function refresh() {
            const refreshId = ++latestRefresh;
            let path = board.dataset.view === 'mine' ? '/api/trips/mine' : '/api/trips';
            if (board.dataset.view === 'book') {
                const params = new URLSearchParams();
                for (const key of ['origin', 'destination', 'crop', 'storage', 'quantityKg']) if (search[key]?.trim()) params.set(key, search[key].trim());
                if (search.departureDate) {
                    const from = new Date(search.departureDate + 'T00:00:00');
                    const to = new Date(from); to.setDate(to.getDate() + 1);
                    params.set('from', from.toISOString()); params.set('to', to.toISOString());
                }
                if (params.size) path += '?' + params.toString();
            }
            status.textContent = 'Đang tải chuyến…';
            const result = await request(path);
            if (refreshId !== latestRefresh) return;
            list.replaceChildren();
            const matches = result.trips;
            status.textContent = matches.length ? '' : 'Chưa có chuyến phù hợp.';
            if (matches.length === 100) status.textContent = 'Hiển thị tối đa 100 chuyến. Hãy nhập thêm điều kiện để thu hẹp kết quả.';
            for (const trip of matches) {
                const card = document.createElement('article'); card.className = 'trip-offer';
                card.append(text('h2', trip.origin + ' → ' + trip.destination, 'h5 fw-bold'));
                card.append(text('p', 'Khởi hành: ' + new Date(trip.departureAt).toLocaleString('vi-VN')));
                card.append(text('p', 'Hàng: ' + trip.crop + ' · Bảo quản: ' + trip.storage));
                card.append(text('p', 'Còn trống: ' + trip.remainingKg.toLocaleString('vi-VN') + ' kg'));
                const tripLabels = { open: 'Đang nhận yêu cầu', pickup: 'Đang đến lấy hàng', transit: 'Đang giao hàng', completed: 'Đã giao hàng' };
                const bookingLabels = { pending: 'Chờ tài xế xác nhận', accepted: 'Tài xế đã nhận', rejected: 'Tài xế từ chối', cancelled: 'Đã hủy' };
                card.append(text('p', 'Trạng thái: ' + (tripLabels[trip.status] || 'Không xác định')));
                if (board.dataset.view === 'mine' && trip.history?.length) {
                    const history = document.createElement('details');
                    history.append(text('summary', 'Lịch sử chuyến'));
                    for (const entry of trip.history) history.append(text('p', (tripLabels[entry.status] || entry.status) + ' · ' + new Date(entry.at).toLocaleString('vi-VN')));
                    card.append(history);
                }
                if (trip.myBookedKg) card.append(text('p', 'Yêu cầu của bạn: ' + trip.myBookedKg + ' kg · ' + (bookingLabels[trip.myBookingStatus] || 'Không xác định')));
                if (trip.myBookingUpdatedAt) card.append(text('p', 'Cập nhật: ' + new Date(trip.myBookingUpdatedAt).toLocaleString('vi-VN'), 'text-muted small'));
                function action(label, path, body) {
                    const button = text('button', label, 'btn btn-outline-success me-2 mb-2');
                    button.type = 'button';
                    button.addEventListener('click', async () => {
                        if (!window.confirm('Xác nhận: ' + label + '?')) return;
                        button.disabled = true;
                        try {
                            await request(path, { method: 'POST', body: JSON.stringify(body) });
                            try { await refresh(); status.textContent = 'Đã cập nhật.'; }
                            catch { status.textContent = 'Đã cập nhật nhưng chưa tải lại được danh sách. Hãy chọn Cập nhật danh sách.'; }
                        }
                        catch (error) {
                            status.textContent = error instanceof TypeError
                                ? 'Mất kết nối. Hãy cập nhật danh sách để kiểm tra kết quả trước khi thử lại.'
                                : error.message + ' Hãy cập nhật danh sách để xem trạng thái mới nhất.';
                            button.disabled = false;
                        }
                    });
                    return button;
                }
                if (board.dataset.view === 'mine' && user.role === 'farmer' && trip.myBookingStatus === 'pending' && trip.status === 'open') {
                    card.append(action('Hủy yêu cầu', '/api/trips/' + trip.id + '/cancel-booking', {}));
                }
                if (user.role === 'driver' && trip.bookings) {
                    const orderedBookings = [...trip.bookings].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
                    if (orderedBookings.length) card.append(text('h3', 'Yêu cầu gửi hàng', 'h6 fw-bold mt-3'));
                    for (const booking of orderedBookings) {
                        const timestamp = booking.updatedAt ? ' · Cập nhật ' + new Date(booking.updatedAt).toLocaleString('vi-VN') : '';
                        card.append(text('p', 'Yêu cầu ' + booking.farmerId.slice(-6) + ': ' + booking.quantityKg + ' kg · ' + (bookingLabels[booking.status] || 'Không xác định') + timestamp));
                        if (booking.status === 'pending' && trip.status === 'open') {
                            const path = '/api/trips/' + trip.id + '/bookings/' + booking.farmerId + '/decision';
                            card.append(action('Nhận yêu cầu', path, { decision: 'accepted' }), action('Từ chối', path, { decision: 'rejected' }));
                        }
                    }
                    const next = { open: ['pickup', 'Đang đến lấy hàng'], pickup: ['transit', 'Đang giao hàng'], transit: ['completed', 'Đã giao hàng'] }[trip.status];
                    if (next) card.append(action(next[1], '/api/trips/' + trip.id + '/status', { status: next[0] }));
                }
                if (board.dataset.view === 'book' && user.role === 'farmer' && !trip.myBookingStatus) {
                    const form = document.createElement('form');
                    form.append(text('p', 'Nhập đúng loại hàng và cách bảo quản của bạn để kiểm tra phù hợp.'));
                    const cropLabel = document.createElement('label'); cropLabel.textContent = 'Loại nông sản của bạn';
                    const cropInput = document.createElement('input'); cropInput.required = true; cropInput.className = 'form-control mb-2'; cropLabel.append(cropInput);
                    cropInput.value = voiceDraft.crop || '';
                    const storageLabel = document.createElement('label'); storageLabel.textContent = 'Cách bảo quản cần thiết';
                    const storageInput = document.createElement('input'); storageInput.required = true; storageInput.className = 'form-control mb-2'; storageLabel.append(storageInput);
                    storageInput.value = voiceDraft.storage || '';
                    form.append(cropLabel, storageLabel);
                    const label = document.createElement('label'); label.textContent = 'Số kg muốn gửi';
                    const input = document.createElement('input'); input.type = 'number'; input.min = '1'; input.max = String(trip.remainingKg); input.step = '1'; input.required = true; input.className = 'form-control mb-2'; label.append(input);
                    if (voiceDraft.quantityKg) input.value = voiceDraft.quantityKg;
                    const submit = text('button', 'Xác nhận đặt chỗ', 'btn btn-success'); submit.type = 'submit'; form.append(label, submit); card.append(form);
                    form.addEventListener('submit', async event => {
                        event.preventDefault(); submit.disabled = true;
                        let bookingSaved = false;
                        try {
                            await request('/api/trips/' + encodeURIComponent(trip.id) + '/book', { method: 'POST', body: JSON.stringify({ origin: trip.origin, destination: trip.destination, crop: cropInput.value, storage: storageInput.value, quantityKg: Number(input.value) }) });
                            bookingSaved = true;
                            try { await refresh(); status.textContent = 'Đã ghi nhận đặt chỗ. Xem lại trong Chuyến của tôi.'; }
                            catch { status.textContent = 'Đã ghi nhận đặt chỗ nhưng chưa tải lại được danh sách. Hãy xem Chuyến của tôi.'; }
                        } catch (error) {
                            status.textContent = error instanceof TypeError ? 'Mất kết nối. Hãy kiểm tra Chuyến của tôi trước khi thử đặt lại.' : error.message;
                        } finally { if (!bookingSaved) submit.disabled = false; }
                    });
                }
                list.append(card);
            }
        }
        await refresh();
    } catch (error) { status.textContent = error instanceof TypeError ? 'Không thể kết nối máy chủ.' : error.message; }
});
