import React, { useState, useEffect } from 'react';

const StaffSupport: React.FC = () => {
    const WHATSAPP_GROUP_LINK = 'https://chat.whatsapp.com/FFcwsA705dt8mMS4FciHxR';

    const [userName, setUserName] = useState('');
    const [subject, setSubject] = useState('');
    const [message, setMessage] = useState('');
    const [category, setCategory] = useState('General');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isSubmitted, setIsSubmitted] = useState(false);
    const [isCopied, setIsCopied] = useState(false);
    const [errors, setErrors] = useState<{ subject?: string; message?: string }>({});
    const [openFaq, setOpenFaq] = useState<number | null>(null);

    const categories = [
        { label: 'General',    icon: '💬' },
        { label: 'Technical',  icon: '🔧' },
        { label: 'Attendance', icon: '📋' },
        { label: 'Salary',     icon: '💰' },
        { label: 'Leave',      icon: '🗓️' },
        { label: 'Other',      icon: '📌' },
    ];

    const referenceDocs = [
        { title: 'Academic Module', href: new URL('../images/Academic Module.pdf', import.meta.url).href },
        { title: 'Attendance Module', href: new URL('../images/Attendance Module.pdf', import.meta.url).href },
        { title: 'Fee Module', href: new URL('../images/Fee Module.pdf', import.meta.url).href },
        { title: 'Student Administration Module', href: new URL('../images/Student Administration Module.pdf', import.meta.url).href },
        { title: 'User Management Module', href: new URL('../images/User Management Module.pdf', import.meta.url).href },
    ];

    const faqs = [
        {
            question: 'How do I reset my password?',
            answer: 'Contact your admin or send a support query. We will reset it within 24 hours.',
        },
        {
            question: 'How can I view my attendance records?',
            answer: 'Navigate to the Attendance module from the sidebar under "My Attendance".',
        },
        {
            question: 'How do I apply for leave?',
            answer: 'Go to Leave Management and click "Apply Leave". Fill in details and submit.',
        },
        {
            question: 'When will my salary be credited?',
            answer: 'Salary is processed on the last working day of each month.',
        },
    ];

    useEffect(() => {
        const savedUser = localStorage.getItem('user');
        let name =
            localStorage.getItem('userName') ||
            localStorage.getItem('user_name') ||
            localStorage.getItem('name') ||
            localStorage.getItem('staffName') ||
            localStorage.getItem('displayName') ||
            '';

        if (!name && savedUser) {
            try {
                const userObj = JSON.parse(savedUser);
                name =
                    userObj?.name ||
                    userObj?.username ||
                    userObj?.userName ||
                    userObj?.displayName ||
                    userObj?.fullName ||
                    userObj?.full_name ||
                    userObj?.first_name ||
                    userObj?.staff_name ||
                    '';
            } catch {
                name = '';
            }
        }

        setUserName(name || '');
    }, []);

    const validate = (): boolean => {
        const e: { subject?: string; message?: string } = {};
        if (!subject.trim() || subject.trim().length < 5) {
            e.subject = 'Subject must be at least 5 characters';
        }
        if (!message.trim() || message.trim().length < 20) {
            e.message = 'Please describe your issue in at least 20 characters';
        }
        setErrors(e);
        return Object.keys(e).length === 0;
    };

    const buildMessage = (): string => {
        const timestamp = new Date().toLocaleString('en-IN', {
            dateStyle: 'medium',
            timeStyle: 'short',
        });
        return (
            `🎓 *Staff Support Query*\n` +
            `━━━━━━━━━━━━━━━━━━━━\n\n` +
            `👤 *From* : ${userName || 'Staff Member'}\n\n` +
            `📋 *Query Details*\n` +
            `• Category : ${category}\n` +
            `• Subject  : ${subject}\n\n` +
            `💬 *Message*\n` +
            `${message}\n\n` +
            `🕐 *Sent on* : ${timestamp}\n` +
            `━━━━━━━━━━━━━━━━━━━━`
        );
    };

    // ── Copy message to clipboard ─────────────────────────────────────────────
    const copyToClipboard = async (text: string): Promise<boolean> => {
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(text);
                return true;
            } else {
                // Fallback for older browsers / non-HTTPS
                const textarea = document.createElement('textarea');
                textarea.value = text;
                textarea.style.position = 'fixed';
                textarea.style.left = '-9999px';
                textarea.style.top = '-9999px';
                document.body.appendChild(textarea);
                textarea.focus();
                textarea.select();
                const success = document.execCommand('copy');
                document.body.removeChild(textarea);
                return success;
            }
        } catch {
            return false;
        }
    };

    // ── Submit ────────────────────────────────────────────────────────────────
    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        e.stopPropagation();
        if (isSubmitting) return;
        if (!validate()) return;

        setIsSubmitting(true);

        try {
            const text = buildMessage();

            // Step 1: Copy message to clipboard
            const copied = await copyToClipboard(text);
            setIsCopied(copied);

            // Step 2: Open the WhatsApp group
            window.open(WHATSAPP_GROUP_LINK, '_blank', 'noopener,noreferrer');

            setIsSubmitted(true);

            // Auto-reset after 20s
            setTimeout(() => {
                setIsSubmitted(false);
                setIsCopied(false);
                setSubject('');
                setMessage('');
                setCategory('General');
                setErrors({});
            }, 20000);
        } catch (err) {
            console.error(err);
            window.open(WHATSAPP_GROUP_LINK, '_blank', 'noopener,noreferrer');
            setIsSubmitted(true);
        } finally {
            setIsSubmitting(false);
        }
    };

    // ── Manual copy on success screen ────────────────────────────────────────
    const handleManualCopy = async () => {
        const copied = await copyToClipboard(buildMessage());
        if (copied) {
            setIsCopied(true);
            setTimeout(() => setIsCopied(false), 3000);
        }
    };

    const WaIcon = ({ cls = 'w-5 h-5' }: { cls?: string }) => (
        <svg className={cls} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
        </svg>
    );

    return (
        <div className="page">
            <div className="mx-auto max-w-6xl">

                {/* ── Header ── */}
                <div className="page-header">
                    <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-700" aria-hidden="true">
                            <WaIcon cls="w-5 h-5" />
                        </span>
                        <div className="min-w-0">
                            <h1 className="page-title">StaffSupport</h1>
                            <p className="page-subtitle">
                                Get help from our support team via WhatsApp
                            </p>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">

                    {/* ══════════════════════════════════════════
                        LEFT — Form
                    ══════════════════════════════════════════ */}
                    <div className="min-w-0 lg:col-span-2">
                        <div className="card overflow-hidden">

                            {/* Card header */}
                            <div className="card-header">
                                <div className="min-w-0">
                                    <h2 className="section-title">Submit Your Query</h2>
                                    <p className="mt-0.5 text-sm text-neutral-500">
                                        Message is copied to clipboard — just paste it in WhatsApp
                                    </p>
                                </div>
                            </div>

                            {/* ── Success screen ── */}
                            {isSubmitted ? (
                                <div className="card-body flex flex-col items-center text-center">
                                    <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent-50">
                                        <svg className="h-7 w-7 text-accent-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                        </svg>
                                    </div>

                                    <h3 className="mb-2 text-lg font-semibold text-neutral-900">
                                        WhatsApp Group Opened!
                                    </h3>

                                    {/* Clipboard status badge */}
                                    <div
                                        role="status"
                                        className={`mb-4 inline-flex max-w-full items-center gap-2 rounded-full px-3 py-1.5 text-left text-[13px] font-medium ${
                                            isCopied
                                                ? 'bg-accent-50 text-accent-700'
                                                : 'bg-warning-50 text-warning-700'
                                        }`}
                                    >
                                        {isCopied ? (
                                            <>
                                                <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                                </svg>
                                                Message copied to clipboard!
                                            </>
                                        ) : (
                                            <>
                                                <svg className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                                                </svg>
                                                Clipboard access denied — copy manually below
                                            </>
                                        )}
                                    </div>

                                    {/* Step guide */}
                                    <div className="mb-4 w-full max-w-md rounded-lg border border-neutral-200 bg-neutral-50 p-4 text-left">
                                        <p className="mb-3 text-sm font-semibold text-neutral-900">
                                            Follow these steps:
                                        </p>
                                        <div className="space-y-3">
                                            {[
                                                'Switch to the WhatsApp tab that just opened',
                                                isCopied
                                                    ? 'Click the message box and press Ctrl+V (or long-press → Paste) to paste'
                                                    : 'Copy the message manually using the button below',
                                                'Press Send 🚀',
                                            ].map((step, i) => (
                                                <div key={i} className="flex items-start gap-3">
                                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent-600 text-xs font-semibold text-white">
                                                        {i + 1}
                                                    </span>
                                                    <p className="min-w-0 text-sm text-neutral-700">{step}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Message box — for manual copy */}
                                    <div className="mb-4 w-full max-w-md">
                                        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-left">
                                            <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-neutral-700">
                                                {buildMessage()}
                                            </pre>
                                        </div>
                                    </div>

                                    {/* Action buttons */}
                                    <div className="flex w-full max-w-md flex-col gap-2 sm:flex-row">
                                        <button
                                            type="button"
                                            onClick={handleManualCopy}
                                            className={`btn flex-1 ${
                                                isCopied
                                                    ? 'border-accent-200 bg-accent-50 text-accent-700'
                                                    : 'btn-secondary'
                                            }`}
                                        >
                                            {isCopied ? (
                                                <>
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                                                    </svg>
                                                    Copied!
                                                </>
                                            ) : (
                                                <>
                                                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                                    </svg>
                                                    Copy Message
                                                </>
                                            )}
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => window.open(WHATSAPP_GROUP_LINK, '_blank', 'noopener,noreferrer')}
                                            className="btn btn-success flex-1"
                                        >
                                            <WaIcon cls="w-4 h-4" />
                                            Open WhatsApp Again
                                        </button>
                                    </div>

                                    <p className="mt-4 text-xs text-neutral-500">
                                        Resets automatically in a few seconds…
                                    </p>
                                </div>

                            ) : (
                                /* ── Form ── */
                                <form onSubmit={handleSubmit} noValidate className="card-body space-y-4">

                                    {/* Sender chip */}
                                    <div className="flex items-center gap-3 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-2.5">
                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-50">
                                            <svg className="h-5 w-5 text-primary-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                            </svg>
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-xs font-medium text-neutral-500">Sending as</p>
                                            <p className="truncate text-sm font-semibold text-neutral-900">
                                                {userName || (
                                                    <span className="italic text-neutral-400">Staff Member</span>
                                                )}
                                            </p>
                                        </div>
                                        <span className="badge badge-neutral shrink-0">
                                            Auto-detected
                                        </span>
                                    </div>

                                    {/* Category chips */}
                                    <div role="group" aria-labelledby="staff-support-category-label">
                                        <span id="staff-support-category-label" className="label label-required">
                                            Query Category
                                        </span>
                                        <div className="flex flex-wrap gap-2">
                                            {categories.map((cat) => (
                                                <button
                                                    type="button"
                                                    key={cat.label}
                                                    onClick={() => setCategory(cat.label)}
                                                    aria-pressed={category === cat.label}
                                                    className={`inline-flex min-h-[2.25rem] items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors ${
                                                        category === cat.label
                                                            ? 'border-primary-600 bg-primary-600 text-white'
                                                            : 'border-neutral-300 bg-white text-neutral-700 hover:border-neutral-400 hover:bg-neutral-50'
                                                    }`}
                                                >
                                                    <span aria-hidden="true">{cat.icon}</span>
                                                    {cat.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Subject */}
                                    <div>
                                        <label htmlFor="staff-support-subject" className="label label-required">
                                            Subject
                                        </label>
                                        <div className="relative">
                                            <div className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400">
                                                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 7h.01M7 3h5c.512 0 1.024.195 1.414.586l7 7a2 2 0 010 2.828l-7 7a2 2 0 01-2.828 0l-7-7A1.994 1.994 0 013 12V7a4 4 0 014-4z" />
                                                </svg>
                                            </div>
                                            <input
                                                id="staff-support-subject"
                                                type="text"
                                                value={subject}
                                                onChange={e => {
                                                    setSubject(e.target.value);
                                                    if (errors.subject) setErrors(p => ({ ...p, subject: undefined }));
                                                }}
                                                placeholder="Brief subject of your query"
                                                aria-invalid={errors.subject ? true : undefined}
                                                className="input pl-9"
                                            />
                                        </div>
                                        {errors.subject && (
                                            <p className="field-error">
                                                {errors.subject}
                                            </p>
                                        )}
                                    </div>

                                    {/* Message */}
                                    <div>
                                        <label htmlFor="staff-support-message" className="label label-required">
                                            Your Message
                                        </label>
                                        <textarea
                                            id="staff-support-message"
                                            value={message}
                                            onChange={e => {
                                                setMessage(e.target.value);
                                                if (errors.message) setErrors(p => ({ ...p, message: undefined }));
                                            }}
                                            rows={5}
                                            placeholder="Describe your issue in detail so we can help you better..."
                                            aria-invalid={errors.message ? true : undefined}
                                            className="textarea resize-none"
                                        />
                                        <div className="mt-1 flex items-start justify-between gap-3">
                                            {errors.message ? (
                                                <p className="text-xs font-medium text-danger-600">
                                                    {errors.message}
                                                </p>
                                            ) : <span />}
                                            <span className={`ml-auto shrink-0 text-xs ${message.length >= 20 ? 'text-accent-700' : 'text-neutral-500'}`}>
                                                {message.length} chars
                                            </span>
                                        </div>
                                    </div>

                                    {/* Message preview */}
                                    {(subject || message) && (
                                        <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
                                            <p className="eyebrow mb-2">
                                                Message Preview
                                            </p>
                                            <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-neutral-700">
                                                {buildMessage()}
                                            </pre>
                                        </div>
                                    )}

                                    {/* How it works */}
                                    <div className="alert alert-info">
                                        <WaIcon cls="w-5 h-5 flex-shrink-0 mt-0.5" />
                                        <div className="min-w-0">
                                            <p className="mb-1 text-[13px] font-semibold">How this works</p>
                                            <p className="text-[13px] leading-relaxed">
                                                ① Click the button below — your message is <strong>copied to clipboard automatically</strong><br />
                                                ② WhatsApp group opens in a new tab<br />
                                                ③ Click the message box and press <strong>Ctrl+V</strong> (or long-press → Paste on mobile) to paste<br />
                                                ④ Press <strong>Send</strong> 🚀
                                            </p>
                                        </div>
                                    </div>

                                    {/* Submit */}
                                    <button
                                        type="submit"
                                        disabled={isSubmitting}
                                        className="btn btn-primary btn-lg w-full whitespace-normal py-2.5 leading-snug"
                                    >
                                        {isSubmitting ? (
                                            <>
                                                <svg className="h-4 w-4 shrink-0 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                                                </svg>
                                                Copying & Opening WhatsApp…
                                            </>
                                        ) : (
                                            <>
                                                <WaIcon cls="w-5 h-5 flex-shrink-0" />
                                                Copy Message & Open WhatsApp
                                            </>
                                        )}
                                    </button>

                                    {/* ── Reference Documents ── */}
                                    <div className="border-t border-neutral-200 pt-4">
                                        <p className="eyebrow mb-2">
                                            Reference Documents
                                        </p>
                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                            {referenceDocs.map((doc, i) => (
                                                <a
                                                    key={i}
                                                    href={doc.href}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="flex min-h-[2.75rem] items-center gap-2 rounded-md border border-neutral-200 bg-white px-3 py-2 text-[13px] font-medium text-neutral-800 transition-colors hover:border-primary-200 hover:bg-primary-50 hover:text-primary-700"
                                                >
                                                    <svg className="h-4 w-4 shrink-0 text-danger-500" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                                        <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 1.5L18.5 9H13V3.5zM6 20V4h5v7h7v9H6z"/>
                                                    </svg>
                                                    <span className="min-w-0 flex-1 break-words">{doc.title}</span>
                                                    <span className="shrink-0 text-neutral-400" aria-hidden="true">↗</span>
                                                </a>
                                            ))}
                                        </div>
                                    </div>

                                </form>
                            )}
                        </div>
                    </div>

                    {/* ══════════════════════════════════════════
                        RIGHT — Info panel
                    ══════════════════════════════════════════ */}
                    <div className="min-w-0 space-y-4">

                        {/* Join group card */}
                        <div className="card card-body">
                            <div className="mb-3 flex items-center gap-3">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-700" aria-hidden="true">
                                    <WaIcon cls="w-5 h-5" />
                                </span>
                                <div className="min-w-0">
                                    <h3 className="text-sm font-semibold text-neutral-900">Support WhatsApp Group</h3>
                                    <p className="text-xs text-neutral-500">Join for instant support</p>
                                </div>
                            </div>
                            <p className="mb-4 text-[13px] leading-relaxed text-neutral-600">
                                All staff queries are handled in our dedicated WhatsApp group. Join to get real-time assistance.
                            </p>
                            <button
                                type="button"
                                onClick={() => window.open(WHATSAPP_GROUP_LINK, '_blank', 'noopener,noreferrer')}
                                className="btn btn-success w-full"
                            >
                                <WaIcon cls="w-4 h-4" />
                                Join Support Group
                            </button>
                        </div>

                        {/* Support hours */}
                        <div className="card card-body">
                            <h3 className="mb-3 text-sm font-semibold text-neutral-900">
                                Support Hours
                            </h3>
                            <div className="space-y-2.5">
                                {[
                                    { day: 'Monday – Friday', time: '9:00 AM – 6:00 PM', active: true },
                                    { day: 'Saturday',        time: '9:00 AM – 2:00 PM', active: true },
                                    { day: 'Sunday',          time: 'Closed',             active: false },
                                ].map((item, i) => (
                                    <div key={i} className="flex items-center justify-between gap-2">
                                        <span className="text-[13px] text-neutral-600">{item.day}</span>
                                        <span className={`badge ${
                                            item.active ? 'badge-success' : 'badge-danger'
                                        }`}>
                                            {item.time}
                                        </span>
                                    </div>
                                ))}
                            </div>
                            <div className="mt-4 flex items-center gap-2 border-t border-neutral-100 pt-3">
                                <span className="h-2 w-2 rounded-full bg-accent-500" aria-hidden="true" />
                                <span className="text-xs font-medium text-accent-700">Support team is online</span>
                            </div>
                        </div>

                        {/* Response times */}
                        <div className="card card-body">
                            <h3 className="mb-3 text-sm font-semibold text-neutral-900">
                                Response Times
                            </h3>
                            <div className="space-y-3">
                                {[
                                    { label: 'WhatsApp Group',  time: '< 1 hour',  color: 'bg-green-500' },
                                    { label: 'Urgent Issues',   time: '< 30 min',  color: 'bg-emerald-500' },
                                    { label: 'General Queries', time: '< 4 hours', color: 'bg-blue-500' },
                                ].map((item, i) => (
                                    <div key={i} className="flex items-center justify-between gap-2">
                                        <div className="flex min-w-0 items-center gap-2">
                                            <span className={`h-2 w-2 shrink-0 rounded-full ${item.color}`} aria-hidden="true" />
                                            <span className="text-[13px] text-neutral-600">{item.label}</span>
                                        </div>
                                        <span className="whitespace-nowrap text-[13px] font-semibold tabular-nums text-neutral-900">{item.time}</span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* FAQ accordion */}
                        <div className="card card-body">
                            <h3 className="mb-3 text-sm font-semibold text-neutral-900">
                                Quick FAQs
                            </h3>
                            <div className="space-y-2">
                                {faqs.map((faq, i) => (
                                    <div key={i} className="overflow-hidden rounded-lg border border-neutral-200">
                                        <button
                                            type="button"
                                            onClick={() => setOpenFaq(openFaq === i ? null : i)}
                                            aria-expanded={openFaq === i}
                                            className="flex min-h-[2.75rem] w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-neutral-50"
                                        >
                                            <span className="text-[13px] font-medium text-neutral-800">{faq.question}</span>
                                            <svg
                                                className={`h-4 w-4 shrink-0 text-neutral-400 transition-transform duration-200 ${openFaq === i ? 'rotate-180' : ''}`}
                                                fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true"
                                            >
                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                                            </svg>
                                        </button>
                                        {openFaq === i && (
                                            <div className="border-t border-neutral-200 bg-neutral-50 px-3 pb-3">
                                                <p className="pt-2 text-[13px] leading-relaxed text-neutral-600">{faq.answer}</p>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default StaffSupport;
