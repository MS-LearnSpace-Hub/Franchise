/** @type {import('tailwindcss').Config} */

// ---------------------------------------------------------------------------
// Design tokens
// ---------------------------------------------------------------------------
// The application historically mixed many Tailwind colour families for the
// same purpose (blue / indigo / violet for primary actions, gray / slate for
// neutrals, green / emerald for success ...). Instead of rewriting thousands
// of class names, the families are remapped here onto one curated scale each,
// so every module automatically shares the same palette.
//
//   primary  -> blue, indigo, violet   (navy-indigo taken from the brand mark)
//   accent   -> green, emerald         (brand green, also "success")
//   neutral  -> gray, slate
//   danger   -> red, rose
//   warning  -> amber, yellow
// ---------------------------------------------------------------------------

const primary = {
    50: '#eff3fb',
    100: '#dde5f6',
    200: '#bccaee',
    300: '#93a8e2',
    400: '#6681d3',
    500: '#4562c2',
    600: '#334ca8',
    700: '#293d89',
    800: '#21316d',
    900: '#1b2857',
    950: '#111a3b',
};

const accent = {
    50: '#edf8f2',
    100: '#d2eedf',
    200: '#a6ddc0',
    300: '#70c79b',
    400: '#38ad74',
    500: '#0f9753',
    600: '#077d43',
    700: '#086538',
    800: '#0a502e',
    900: '#094227',
    950: '#042515',
};

const neutral = {
    50: '#f7f8fa',
    100: '#eff1f4',
    200: '#e3e6eb',
    300: '#ced3db',
    400: '#9aa2af',
    500: '#6a7381',
    600: '#4d5562',
    700: '#3a414c',
    800: '#252b34',
    900: '#161a21',
    950: '#0c0f14',
};

const danger = {
    50: '#fdf3f2',
    100: '#fbe4e2',
    200: '#f7cdc9',
    300: '#f0a8a2',
    400: '#e5776f',
    500: '#d64e45',
    600: '#bf372e',
    700: '#a02b24',
    800: '#852721',
    900: '#6f2621',
    950: '#3c0f0c',
};

const warning = {
    50: '#fff9eb',
    100: '#fef0c7',
    200: '#fde08a',
    300: '#fbc94d',
    400: '#f6ae24',
    500: '#e68f0c',
    600: '#c46c07',
    700: '#a04e0a',
    800: '#843e0f',
    900: '#6f3410',
    950: '#401a04',
};

export default {
    content: [
        "./index.html",
        "./src/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        // Full list (not `extend`) so `xs` sorts before `sm` in the generated CSS.
        screens: { xs: '400px', sm: '640px', md: '768px', lg: '1024px', xl: '1280px', '2xl': '1536px' },
        extend: {
            colors: {
                primary,
                accent,
                neutral,
                danger,
                warning,
                // Legacy family remaps (see note above)
                blue: primary,
                indigo: primary,
                violet: primary,
                green: accent,
                emerald: accent,
                gray: neutral,
                slate: neutral,
                red: danger,
                rose: danger,
                amber: warning,
                yellow: warning,
                surface: {
                    DEFAULT: '#ffffff',
                    muted: neutral[50],
                    sunken: neutral[100],
                },
            },
            fontFamily: {
                sans: ['Inter', 'Noto Sans Arabic', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
            },
            borderRadius: {
                sm: '4px',
                DEFAULT: '6px',
                md: '8px',
                lg: '10px',
                xl: '12px',
                '2xl': '14px',
                '3xl': '18px',
            },
            boxShadow: {
                xs: '0 1px 1px rgb(16 24 40 / 0.04)',
                sm: '0 1px 2px rgb(16 24 40 / 0.05)',
                DEFAULT: '0 1px 2px rgb(16 24 40 / 0.06), 0 1px 3px rgb(16 24 40 / 0.06)',
                md: '0 2px 4px -1px rgb(16 24 40 / 0.05), 0 4px 8px -2px rgb(16 24 40 / 0.07)',
                lg: '0 4px 6px -2px rgb(16 24 40 / 0.04), 0 12px 20px -4px rgb(16 24 40 / 0.09)',
                xl: '0 8px 10px -4px rgb(16 24 40 / 0.04), 0 20px 32px -6px rgb(16 24 40 / 0.11)',
                '2xl': '0 24px 48px -12px rgb(16 24 40 / 0.2)',
                focus: '0 0 0 3px rgb(69 98 194 / 0.22)',
            },
            spacing: {
                'safe-b': 'env(safe-area-inset-bottom, 0px)',
                'safe-t': 'env(safe-area-inset-top, 0px)',
            },
            zIndex: {
                header: '30',
                drawer: '40',
                modal: '50',
                toast: '60',
            },
            keyframes: {
                'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
                'slide-up': {
                    from: { opacity: '0', transform: 'translateY(8px)' },
                    to: { opacity: '1', transform: 'translateY(0)' },
                },
                'sheet-up': {
                    from: { transform: 'translateY(100%)' },
                    to: { transform: 'translateY(0)' },
                },
                'drawer-in': {
                    from: { transform: 'translateX(-100%)' },
                    to: { transform: 'translateX(0)' },
                },
                shimmer: {
                    from: { backgroundPosition: '200% 0' },
                    to: { backgroundPosition: '-200% 0' },
                },
            },
            animation: {
                'fade-in': 'fade-in 150ms ease-out',
                'slide-up': 'slide-up 180ms ease-out',
                'sheet-up': 'sheet-up 220ms cubic-bezier(0.32, 0.72, 0, 1)',
                'drawer-in': 'drawer-in 220ms cubic-bezier(0.32, 0.72, 0, 1)',
                shimmer: 'shimmer 1.6s linear infinite',
            },
        },
    },
    plugins: [],
}
