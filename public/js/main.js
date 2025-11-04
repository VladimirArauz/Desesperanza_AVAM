// Simple frontend interactions
async function api(path, method='GET', body=null) {
  const opts = { method, headers: {} };
  if (body && !(body instanceof FormData)) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  } else if (body instanceof FormData) {
    opts.body = body;
  }
  const res = await fetch(path, opts);
  // Try to parse JSON safely
  try { return await res.json(); } catch(e) { return {}; }
}

// Update nav based on auth state
async function updateAuthUI() {
  try {
    const me = await api('/api/me');
    const nav = document.querySelector('.navbar .navbar-nav');
    if (!nav) return;
    if (me && me.user) {
      // show cart link for all logged users, show admin only if is_admin flag set
      nav.innerHTML = `
        <li class="nav-item"><span class="nav-link">Hola, ${escapeHtml(me.user.name || me.user.email)}</span></li>
        <li class="nav-item"><a class="nav-link" href="/cart.html">Carrito</a></li>
        ${me.user.is_admin ? '<li class="nav-item"><a class="nav-link" href="/admin.html">Admin</a></li>' : ''}
        <li class="nav-item"><a class="nav-link" href="#" id="logout-btn">Cerrar sesión</a></li>
      `;
      const btn = document.getElementById('logout-btn');
      if (btn) btn.addEventListener('click', async (e) => {
        e.preventDefault();
        await api('/api/auth/logout', 'POST');
        location.href = '/';
      });
    } else {
      // not authenticated: show login/register and cart; do not show admin
      nav.innerHTML = `
        <li class="nav-item"><a class="nav-link" href="/login.html">Iniciar sesión</a></li>
        <li class="nav-item"><a class="nav-link" href="/register.html">Registrarse</a></li>
        <li class="nav-item"><a class="nav-link" href="/cart.html">Carrito</a></li>
      `;
    }
  } catch (e) { console.error('auth ui', e); }
}

function escapeHtml(s){ if(!s) return ''; return String(s).replace(/[&<>"']/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }

// Load breads on index (Bootstrap cards)
async function loadBreads() {
  const el = document.getElementById('breads');
  if (!el) return;
  const list = await api('/api/breads');
  el.innerHTML = '';
  const seasonal = [];
  const row = document.createElement('div'); row.className = 'row g-3';
  list.forEach(b => {
    const col = document.createElement('div'); col.className = 'col-sm-6 col-md-4';
    const card = document.createElement('div'); card.className = 'card h-100 shadow-sm';
    const imgHtml = b.image_path ? `<img src="/${b.image_path}" class="card-img-top" alt="${escapeHtml(b.name)}">` : '';
    card.innerHTML = `
      ${imgHtml}
      <div class="card-body d-flex flex-column">
        <h5 class="card-title">${escapeHtml(b.name)}</h5>
        <p class="card-text text-muted small">${escapeHtml(b.description || '')}</p>
          <div class="mt-auto">
          <p class="mb-1"><strong>$${Number(b.price).toFixed(2)}</strong> <span class="text-muted">- ${b.stock} disponibles</span></p>
          <div class="d-flex gap-2">
            <button data-id="${b.id}" class="btn btn-sm btn-primary add">Agregar</button>
          </div>
        </div>
      </div>
    `;
    col.appendChild(card);
    row.appendChild(col);
    if (b.seasonal) seasonal.push(b);
  });
  el.appendChild(row);
  // setup add buttons
  row.querySelectorAll('.add').forEach(btn => btn.addEventListener('click', async (e) => {
    const id = e.target.dataset.id;
    await api('/api/cart/add', 'POST', { breadId: id, quantity: 1 });
    // small toast-like feedback
    showToast('Agregado al carrito');
  }));
  renderCarousel(seasonal);
}

function showToast(msg){
  // simple temporary message using Bootstrap alert
  const existing = document.getElementById('app-toast');
  if (existing) existing.remove();
  const t = document.createElement('div');
  t.id = 'app-toast';
  t.className = 'position-fixed bottom-0 end-0 m-3';
  t.innerHTML = `<div class="alert alert-success shadow">${escapeHtml(msg)}</div>`;
  document.body.appendChild(t);
  setTimeout(()=>{ t.remove(); }, 2000);
}

function renderCarousel(items) {
  const el = document.getElementById('carousel');
  if (!el) return;
  el.innerHTML = '';
  if (!items || !items.length) {
    el.innerHTML = '<p class="text-muted">No hay panes de temporada por ahora.</p>';
    return;
  }
  const id = 'seasonCarousel';
  const indicators = document.createElement('div'); indicators.className = 'carousel-indicators';
  const inner = document.createElement('div'); inner.className = 'carousel-inner';
  items.forEach((it, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.setAttribute('data-bs-target', `#${id}`); btn.setAttribute('data-bs-slide-to', String(idx));
    if (idx===0) { btn.className='active'; btn.setAttribute('aria-current','true'); }
    indicators.appendChild(btn);

    const item = document.createElement('div'); item.className = `carousel-item ${idx===0? 'active':''}`;
    item.innerHTML = `
      <div class="d-flex align-items-center gap-3 p-3">
        ${it.image_path? `<img src="/${it.image_path}" style="width:140px;height:auto;object-fit:cover;" class="rounded">` : ''}
        <div>
          <h5 class="mb-1">${escapeHtml(it.name)}</h5>
          <p class="mb-1 text-muted small">${escapeHtml(it.theme || '')}</p>
          <p class="mb-0"><strong>$${Number(it.price).toFixed(2)}</strong></p>
        </div>
      </div>
    `;
    inner.appendChild(item);
  });
  const carousel = document.createElement('div'); carousel.id = id; carousel.className = 'carousel slide';
  carousel.appendChild(indicators); carousel.appendChild(inner);
  // controls
  carousel.innerHTML += `
    <button class="carousel-control-prev" type="button" data-bs-target="#${id}" data-bs-slide="prev">
      <span class="carousel-control-prev-icon" aria-hidden="true"></span>
      <span class="visually-hidden">Previous</span>
    </button>
    <button class="carousel-control-next" type="button" data-bs-target="#${id}" data-bs-slide="next">
      <span class="carousel-control-next-icon" aria-hidden="true"></span>
      <span class="visually-hidden">Next</span>
    </button>
  `;
  el.appendChild(carousel);
  // init via bootstrap if available
  try { const bs = bootstrap.Carousel; if (bs) new bs(document.getElementById(id), { interval: 3000 }); } catch(e){}
}

// Register
const regForm = document.getElementById('register-form');
if (regForm) regForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(regForm);
  const body = Object.fromEntries(fd.entries());
  const res = await api('/api/auth/register', 'POST', body);
  if (res.ok) { location.href = '/'; } else showToast(res.error || 'Error al registrar');
});

// Login
const loginForm = document.getElementById('login-form');
if (loginForm) loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(loginForm);
  const body = Object.fromEntries(fd.entries());
  const res = await api('/api/auth/login', 'POST', body);
  if (res.ok) { location.href = '/'; } else showToast(res.error || 'Error al iniciar sesión');
});

// Admin: list and submit
async function loadAdmin() {
  const table = document.querySelector('#breads-table tbody');
  if (!table) return;
  const list = await api('/api/breads');
  table.innerHTML = '';
  list.forEach(b => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${b.id}</td><td>${escapeHtml(b.name)}</td><td>${b.stock}</td><td>${Number(b.price).toFixed(2)}</td><td><button data-id="${b.id}" class="btn btn-sm btn-outline-primary edit">Editar</button> <button data-id="${b.id}" class="btn btn-sm btn-outline-danger del">Eliminar</button></td>`;
    table.appendChild(tr);
  });
  document.querySelectorAll('.del').forEach(btn => btn.addEventListener('click', async e=>{
    if (!confirm('Eliminar?')) return;
    const id = e.target.dataset.id;
    await api('/api/breads/'+id, 'DELETE');
    loadAdmin();
  }));
  document.querySelectorAll('.edit').forEach(btn => btn.addEventListener('click', async e=>{
    const id = e.target.dataset.id;
    const b = await api('/api/breads/'+id);
    const form = document.getElementById('bread-form');
    form.id.value = b.id; form.name.value = b.name; form.description.value = b.description; form.price.value = b.price; form.stock.value = b.stock; form.theme.value = b.theme || '';
    form.seasonal.checked = b.seasonal==1;
  }));
}

const breadForm = document.getElementById('bread-form');
if (breadForm) breadForm.addEventListener('submit', async (e)=>{
  e.preventDefault();
  const id = breadForm.id.value;
  const fd = new FormData(breadForm);
  if (id) {
    const res = await fetch('/api/breads/'+id, { method: 'PUT', body: fd });
    const json = await res.json();
    if (json.ok) { alert('Actualizado'); loadAdmin(); } else alert(json.error || 'Error');
  } else {
    const res = await fetch('/api/breads', { method: 'POST', body: fd });
    const json = await res.json();
    if (json.ok) { alert('Creado'); loadAdmin(); } else alert(json.error || 'Error');
  }
});

// Cart page load - improved UI, quantity controls and checkout
async function loadCartPage() {
  const el = document.getElementById('cart-contents');
  if (!el) return;
  const res = await api('/api/cart');
  el.innerHTML = '';
  const items = res.items || [];
  if (!items.length) { el.innerHTML = '<p class="text-muted">Carrito vacío</p>'; return; }

  const list = document.createElement('div'); list.className = 'list-group';
  let total = 0;
  items.forEach(it => {
    total += Number(it.price) * Number(it.quantity || 0);
    const item = document.createElement('div'); item.className = 'list-group-item d-flex align-items-center justify-content-between gap-3';
    item.innerHTML = `
      <div class="d-flex align-items-center gap-3">
        ${it.image_path? `<img src="/${it.image_path}" style="width:64px;height:64px;object-fit:cover" class="rounded">` : ''}
        <div>
          <div class="fw-semibold">${escapeHtml(it.name)}</div>
          <div class="text-muted small">$${Number(it.price).toFixed(2)}</div>
        </div>
      </div>
      <div class="d-flex align-items-center gap-2">
        <input type="number" min="1" max="${it.stock}" value="${it.quantity}" data-id="${it.breadId}" class="form-control form-control-sm qty-input" style="width:80px">
        <button class="btn btn-sm btn-outline-danger remove" data-id="${it.breadId}">Eliminar</button>
      </div>
    `;
    list.appendChild(item);
  });
  el.appendChild(list);

  const footer = document.createElement('div'); footer.className = 'mt-3 d-flex justify-content-between align-items-center';
  footer.innerHTML = `<div><strong>Total: $${Number(total).toFixed(2)}</strong></div><div><button id="checkout-btn" class="btn btn-success">Pagar</button></div>`;
  el.appendChild(footer);

  // handlers
  el.querySelectorAll('.remove').forEach(btn=> btn.addEventListener('click', async e=>{
    const id = e.target.dataset.id; await api('/api/cart/remove','POST',{breadId:id}); loadCartPage();
  }));
  el.querySelectorAll('.qty-input').forEach(input=> input.addEventListener('change', async e=>{
    const id = e.target.dataset.id; const q = Number(e.target.value) || 1;
    await api('/api/cart/update','POST',{breadId:id, quantity: q}); loadCartPage();
  }));

  const checkout = document.getElementById('checkout-btn');
  if (checkout) checkout.addEventListener('click', async ()=>{
    // Simple client-side checkout: clear cart items via update to 0
    const current = await api('/api/cart');
    const its = current.items || [];
    for (const it of its) {
      await api('/api/cart/update','POST',{breadId: it.breadId, quantity: 0});
    }
    showToast('Compra realizada (simulada). Gracias!');
    loadCartPage();
  });
}

// Init
document.addEventListener('DOMContentLoaded', async ()=>{
  await updateAuthUI();
  loadBreads(); loadAdmin(); loadCartPage();
});
