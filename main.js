// ── Mobile navigation overlay ──────────────────────────────────────────────
const toggle = document.querySelector('.toggle-button');
const overlay = document.querySelector('.nav-overlay');
const closeBtn = document.querySelector('.close-button');

const openOverlay  = () => overlay.classList.add('active');
const closeOverlay = () => overlay.classList.remove('active');

toggle.addEventListener('click', openOverlay);
closeBtn.addEventListener('click', closeOverlay);

// Close when tapping a nav link (mobile UX)
overlay.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', closeOverlay);
});

// Close on Escape key
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeOverlay();
});

// ── Hero swiper ────────────────────────────────────────────────────────────
const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

// Only the home page has the hero swiper; the other pages share this file.
if (document.querySelector('.hero-swiper')) new Swiper('.hero-swiper', {
    loop: true,
    slidesPerView: 1,
    speed: 900,

    // Disable mouse-drag swiping on desktop — this is the fix for text
    // selection being hijacked by the swiper's pointer event listener.
    // Touch events on real touch devices are unaffected.
    simulateTouch: false,

    autoplay: !isTouchDevice ? {
        delay: 4000,
        disableOnInteraction: false,
        pauseOnMouseEnter: true,  // handles pause/resume on hover
    } : false,

    pagination: {
        el: '.swiper-pagination',
        clickable: true,
    },

    navigation: {
        nextEl: '.swiper-button-next',
        prevEl: '.swiper-button-prev',
    },

    keyboard: {
        enabled: true,
    },

    a11y: {
        enabled: true,
    },
});
