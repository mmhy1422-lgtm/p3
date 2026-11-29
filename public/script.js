// التحقق الحقيقي من جلسة السيرفر
fetch('/api/session')
    .then(res => res.json())
    .then(session => {
        if (!session.authenticated) {
            window.location.replace('login.html');
            return;
        }
        localStorage.setItem('isLoggedIn', 'true');
        localStorage.setItem('userRole', session.user.role);
        localStorage.setItem('userName', session.user.name);
    })
    .catch(() => window.location.replace('login.html'));

const userName = localStorage.getItem('userName') || 'عميلنا العزيز';
const userDisplayName = document.getElementById('user-display-name');
if (userDisplayName) {
    userDisplayName.innerText = `أهلاً، ${userName}`;
}

document.addEventListener('mousemove', (event) => {
    const cursor = document.querySelector('.custom-cursor');
    const follower = document.querySelector('.custom-cursor-follower');
    if (!cursor || !follower) return;

    document.body.classList.add('cursor-active');
    cursor.style.left = `${event.clientX}px`;
    cursor.style.top = `${event.clientY}px`;

    window.setTimeout(() => {
        follower.style.left = `${event.clientX}px`;
        follower.style.top = `${event.clientY}px`;
    }, 30);
});

document.addEventListener('mouseleave', () => {
    document.body.classList.remove('cursor-active');
});

document.addEventListener('DOMContentLoaded', () => {
    const revealElements = document.querySelectorAll('.reveal');
    const revealOnScroll = () => {
        revealElements.forEach(element => {
            if (element.getBoundingClientRect().top < window.innerHeight - 60) {
                element.classList.add('active');
            }
        });
    };

    revealOnScroll();
    window.addEventListener('scroll', revealOnScroll, { passive: true });
    window.addEventListener('resize', revealOnScroll);

    document.querySelectorAll('.nav-link[href^="#"]').forEach(link => {
        link.addEventListener('click', event => {
            const targetId = link.getAttribute('href');
            const target = document.querySelector(targetId);
            if (!target) return;

            event.preventDefault();
            target.scrollIntoView({ behavior: 'smooth', block: 'start' });

            target.classList.remove('section-entering');
            target.querySelectorAll('.reveal').forEach(element => element.classList.remove('active'));

            window.setTimeout(() => {
                target.classList.add('section-entering');
                target.querySelectorAll('.reveal').forEach(element => element.classList.add('active'));
            }, 350);

            window.setTimeout(() => {
                target.classList.remove('section-entering');
            }, 1100);

            history.replaceState(null, '', targetId);
        });
    });
});

function logout() {
    localStorage.clear();
    fetch('/api/logout', { method: 'POST' }).finally(() => {
        window.location.href = 'login.html';
    });
}

// تحميل المنيو والعروض من السيرفر فور فتح الصفحة
window.onload = function() {
    fetchMenu();
    fetchOffers();
    loadMyOrders();
    loadMenuPdf();
    loadCardBadges();
    loadPageContent();
    loadReviews();
};

async function loadPageContent() {
    try {
        const res = await fetch('/api/page-content');
        const content = await res.json();
        const setText = (id, value) => {
            const element = document.getElementById(id);
            if (element && value !== undefined && value !== null) element.innerText = value;
        };
        setText('hero-title', content.heroTitle);
        setText('hero-highlight', content.heroHighlight);
        setText('hero-text', content.heroText);
        setText('offers-title', content.offersTitle);
        setText('offers-text', content.offersText);
        setText('about-badge', content.aboutBadge);
        setText('about-title', content.aboutTitle);
        setText('about-text', content.aboutText);
        setText('menu-title', content.menuTitle);
        setText('menu-text', content.menuText);
        setText('reviews-title', content.reviewsTitle);
        setText('footer-text', content.footerText);
        if (content.aboutImage) document.getElementById('about-image').src = content.aboutImage;
    } catch (e) {}
}

async function loadReviews() {
    try {
        const res = await fetch('/api/reviews');
        const reviews = await res.json();
        const grid = document.getElementById('reviews-grid');
        if (!grid) return;
        if (!reviews.length) {
            grid.innerHTML = '';
            return;
        }
        grid.innerHTML = reviews.map(review => `
            <div class="bg-zinc-900/60 backdrop-blur-md p-5 sm:p-8 rounded-3xl shadow-xl border border-zinc-800/80 space-y-3">
                <div class="flex text-amber-400 gap-1 text-xs sm:text-sm">${'<i class="fa-solid fa-star"></i>'.repeat(Math.max(1, Math.min(5, review.rating || 5)))}</div>
                <p class="text-zinc-300 text-xs sm:text-sm leading-relaxed">"${review.text}"</p>
                <h4 class="font-bold text-white text-xs sm:text-base">- ${review.name}</h4>
            </div>
        `).join('');
    } catch (e) {}
}

async function loadCardBadges() {
    try {
        const res = await fetch('/api/card-badges');
        const badges = await res.json();
        document.querySelectorAll('[data-card-badge="menu"]').forEach(el => {
            el.innerText = badges?.menu || el.innerText;
        });
        document.querySelectorAll('[data-card-badge="offer"]').forEach(el => {
            el.innerText = badges?.offer || el.innerText;
        });
    } catch (e) {}
}

async function loadMenuPdf() {
    const button = document.getElementById('download-pdf-btn');
    if (!button) return;

    try {
        const res = await fetch('/api/menu-pdf');
        const pdf = await res.json();
        button.dataset.pdfUrl = pdf ? pdf.url : '';
        button.disabled = !pdf;
        button.classList.toggle('opacity-50', !pdf);
        button.classList.toggle('cursor-not-allowed', !pdf);
        document.getElementById('dl-text').innerText = pdf ? 'تحميل المنيو PDF' : 'لم يتم رفع المنيو PDF';
    } catch (e) {
        button.dataset.pdfUrl = '';
    }
}

async function triggerDownload() {
    const button = document.getElementById('download-pdf-btn');
    let pdfUrl = button ? button.dataset.pdfUrl : '';

    if (!pdfUrl) {
        try {
            const res = await fetch('/api/menu-pdf');
            const pdf = await res.json();
            pdfUrl = pdf ? pdf.url : '';
        } catch (e) {}
    }

    if (!pdfUrl) {
        showToast('تنبيه', 'لم يقم الأدمن برفع ملف المنيو PDF بعد');
        return;
    }

    window.open(pdfUrl, '_blank');
}

async function fetchMenu() {
    try {
        const res = await fetch('/api/menu');
        const menu = await res.json();
        const grid = document.getElementById('menu-grid');

        if (!grid) return;
        if (menu.length === 0) {
            return;
        }

        let html = '';
        menu.forEach(item => {
            html += `
            <div onclick="openProductModal('${item.name}', ${item.price}, '${item.desc}', '${item.img}')" class="cursor-pointer bg-zinc-900/60 border border-zinc-800 rounded-3xl overflow-hidden hover:border-amber-500/50 transition flex flex-col justify-between group">
                <div>
                    <div class="h-48 overflow-hidden relative">
                        <img src="${item.img}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300">
                        ${item.badge ? `<span class="absolute top-4 right-4 bg-gradient-to-r from-amber-500 to-orange-500 text-zinc-950 font-black text-xs px-3 py-1 rounded-full shadow-lg">${item.badge}</span>` : ''}
                    </div>
                    <div class="p-6 space-y-2">
                        <h3 class="text-lg font-bold text-white group-hover:text-amber-400 transition">${item.name}</h3>
                        <p class="text-zinc-400 text-xs line-clamp-2">${item.desc}</p>
                    </div>
                </div>
                <div class="p-6 pt-0 flex items-center justify-between">
                    <span class="text-xl font-black text-amber-400">${item.price} ج.م</span>
                    <span class="bg-amber-500/20 text-amber-400 px-3 py-1.5 rounded-xl text-xs font-bold">التفاصيل</span>
                </div>
            </div>
            `;
        });
        grid.innerHTML = html;
    } catch(e) { console.error(e); }
}

async function fetchOffers() {
    try {
        const res = await fetch('/api/offers');
        const offers = await res.json();
        const grid = document.getElementById('offers-grid');

        if (!grid) return;
        if (offers.length === 0) {
            grid.innerHTML = '<p class="text-zinc-500 text-center col-span-full py-6">لا توجد عروض حالياً</p>';
            return;
        }

        let html = '';
        offers.forEach(offer => {
            html += `
            <div onclick="openProductModal('${offer.name}', ${offer.price}, '${offer.desc}', '${offer.img}')" class="cursor-pointer bg-zinc-900/60 border border-zinc-800 rounded-3xl overflow-hidden hover:border-amber-500/50 transition flex flex-col justify-between group">
                <div>
                    <div class="h-48 overflow-hidden relative">
                        <img src="${offer.img}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300">
                        ${offer.badge ? `<span class="absolute top-4 right-4 bg-gradient-to-r from-amber-500 to-orange-500 text-zinc-950 text-xs font-black px-3 py-1 rounded-full shadow-lg">${offer.badge}</span>` : ''}
                    </div>
                    <div class="p-6 space-y-2">
                        <h3 class="text-lg font-bold text-white group-hover:text-amber-400 transition">${offer.name}</h3>
                        <p class="text-zinc-400 text-xs line-clamp-2">${offer.desc}</p>
                    </div>
                </div>
                <div class="p-6 pt-0 flex items-center justify-between">
                    <span class="text-xl font-black text-amber-400">${offer.price} ج.م</span>
                    <span class="bg-amber-500/20 text-amber-400 px-3 py-1.5 rounded-xl text-xs font-bold">اطلب الآن</span>
                </div>
            </div>
            `;
        });
        grid.innerHTML = html;
    } catch(e) { console.error(e); }
}

// السلة وإدارة الطلبات
let cart = [];
let currentModalItem = null;

function toggleCart() {
    const drawer = document.getElementById('cart-drawer');
    const overlay = document.getElementById('cart-overlay');
    drawer.classList.toggle('-translate-x-full');
    overlay.classList.toggle('hidden');
}

function openProductModal(name, price, desc, img) {
    currentModalItem = { name, price, desc, img };
    document.getElementById('modal-title').innerText = name;
    document.getElementById('modal-desc').innerText = desc;
    document.getElementById('modal-base-price').innerText = price + ' ج.م';
    document.getElementById('modal-total-price').innerText = price + ' ج.م';
    document.getElementById('modal-img').src = img;

    const modal = document.getElementById('product-modal');
    modal.classList.remove('hidden');
    setTimeout(() => document.getElementById('modal-content').classList.remove('scale-95', 'opacity-0'), 10);
}

function closeProductModal() {
    document.getElementById('modal-content').classList.add('scale-95', 'opacity-0');
    setTimeout(() => document.getElementById('product-modal').classList.add('hidden'), 300);
}

function addModalItemToCart() {
    cart.push({...currentModalItem});
    updateCartUI();
    closeProductModal();
    showToast('تمت الإضافة', 'تمت إضافة الوجبة لسلة المشتريات');
}

function updateCartUI() {
    document.getElementById('cart-badge').innerText = cart.length;
    const container = document.getElementById('cart-items');
    
    if (cart.length === 0) {
        container.innerHTML = '<p class="text-zinc-500 text-center py-8">السلة فارغة حالياً</p>';
        document.getElementById('cart-total').innerText = '٠ ج.م';
        return;
    }

    let html = '';
    let total = 0;
    cart.forEach((item, index) => {
        total += item.price;
        html += `
        <div class="flex items-center gap-3 bg-zinc-950 p-3 rounded-xl border border-zinc-800">
            <img src="${item.img}" class="w-12 h-12 rounded-lg object-cover">
            <div class="flex-1"><h4 class="text-sm font-bold text-white">${item.name}</h4><div class="text-amber-400 text-xs">${item.price} ج.م</div></div>
            <button onclick="cart.splice(${index},1);updateCartUI();" class="text-red-400"><i class="fa-solid fa-trash text-xs"></i></button>
        </div>`;
    });
    container.innerHTML = html;
    document.getElementById('cart-total').innerText = total + ' ج.م';
    document.getElementById('checkout-total-price').innerText = total + ' ج.م';
}

function checkout() {
    if (cart.length === 0) { showToast('تنبيه', 'السلة فارغة!'); return; }
    toggleCart();
    const modal = document.getElementById('checkout-modal');
    modal.classList.remove('hidden');
    setTimeout(() => document.getElementById('checkout-modal-content').classList.remove('scale-95', 'opacity-0'), 10);
}

function closeCheckoutModal() {
    document.getElementById('checkout-modal-content').classList.add('scale-95', 'opacity-0');
    setTimeout(() => document.getElementById('checkout-modal').classList.add('hidden'), 300);
}

async function submitOrder() {
    const name = document.getElementById('checkout-name').value;
    const phone = document.getElementById('checkout-phone').value;
    const address = document.getElementById('checkout-address').value;

    if (!name || !phone || !address) { showToast('خطأ', 'أدخل بيانات التوصيل كاملة'); return; }

    let total = cart.reduce((sum, item) => sum + item.price, 0);

    try {
        const res = await fetch('/api/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, phone, address, items: cart, total })
        });
        const data = await res.json();
        if (data.success) {
            showToast('نجاح', `تم إرسال طلبك برقم ${data.orderId}`);
            closeCheckoutModal();
            cart = [];
            updateCartUI();
            loadMyOrders();
        }
    } catch(e) { showToast('خطأ', 'تعذر إرسال الطلب'); }
}

async function loadMyOrders() {
    try {
        const res = await fetch('/api/orders');
        const orders = await res.json();
        const container = document.getElementById('my-orders-list');
        
        if (orders.length === 0) { container.innerHTML = '<p class="text-zinc-500 text-center py-4 text-xs">لا توجد طلبات سابقة</p>'; return; }

        let html = '';
        orders.reverse().forEach(order => {
            let color = 'text-amber-400 bg-amber-500/10 border-amber-500/20';
            if (order.status === 'في الطريق') color = 'text-blue-400 bg-blue-500/10 border-blue-500/20';
            if (order.status === 'تم التسليم') color = 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20';

            html += `
            <div class="bg-zinc-950 border border-zinc-800 p-4 rounded-2xl flex items-center justify-between text-xs">
                <div>
                    <span class="font-bold text-white">${order.id} - ${order.total} ج.م</span>
                    <p class="text-zinc-400 mt-1">${order.date}</p>
                </div>
                <span class="px-3 py-1 rounded-full font-bold border ${color}">${order.status}</span>
            </div>`;
        });
        container.innerHTML = html;
    } catch(e) {}
}

function showToast(title, msg) {
    const toast = document.getElementById('toast');
    document.getElementById('toast-title').innerText = title;
    document.getElementById('toast-msg').innerText = msg;
    toast.classList.remove('translate-y-32', 'opacity-0');
    setTimeout(() => toast.classList.add('translate-y-32', 'opacity-0'), 3000);
}