import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Award, Sparkles, Image as ImageIcon, Network, RefreshCw, Smartphone, Check, Minus, ChevronRight, Repeat, PlusSquare, Ban, Send } from 'lucide-react';
import { useT } from '../lib/i18n';
import { usePlan, loadPlan, fmtBytes, PLAY_URL, useLimitAsk } from '../lib/premium';
import { Button, IconButton, PageHeader, Sheet } from '../components/ui';
import { cx } from '../lib/util';

/** Yodla Premium on the web: status and usage. Subscriptions are sold in the Android app (Google Play). */
export function PremiumPage() {
  const { t, locale } = useT();
  const nav = useNavigate();
  const plan = usePlan();
  useEffect(() => { loadPlan(); }, []);
  const rows: [typeof Sparkles, string, string | null, string][] = [
    [Repeat, t('premiumReviews'), '50', '∞'],
    [PlusSquare, t('premiumNewCards'), '20', '∞'],
    [Ban, t('premiumNoAds'), null, '✓'],
    [Send, t('premiumTelegram'), null, '✓'],
    [Sparkles, t('premiumAiPerDay'), '10', '300'],
    [ImageIcon, t('premiumImages'), '100 MB', '5 GB'],
    [Network, 'Claude · ChatGPT · Gemini', null, '✓'],
    [RefreshCw, t('premiumSync'), '✓', '✓'],
  ];
  const bar = (used: number, limit: number) => (
    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-900/[.07] dark:bg-white/10"><div className={cx('h-full rounded-full', used >= limit ? 'bg-rose-500' : 'bg-brand-500')} style={{ width: `${Math.min(100, (used / Math.max(1, limit)) * 100)}%` }} /></div>
  );
  return (
    <div className="space-y-4">
      <PageHeader title={t('premium')} back={<IconButton label="Back" onClick={() => nav(-1)}><ArrowLeft size={22} /></IconButton>} />
      <section className="rounded-[2rem] bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 p-6 text-center text-white">
        <span className="mx-auto grid h-16 w-16 place-items-center rounded-3xl bg-white/20"><Award size={34} /></span>
        <h2 className="mt-3 text-3xl font-extrabold">Yodla Premium</h2>
        <p className="mt-1 text-sm opacity-85">{plan?.premium ? t('premiumActive') : t('premiumTagline')}</p>
        {plan?.premium && <p className="mt-3 inline-block rounded-full bg-white/20 px-4 py-1.5 text-sm font-bold">{plan.until ? t('premiumUntil', { d: new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(plan.until) }) : t('premiumForever')}</p>}
      </section>
      {plan && (
        <section className="card-surface space-y-3 rounded-3xl p-4">
          <p className="text-sm font-bold">{t('premiumUsage')}</p>
          <div><div className="flex justify-between text-sm"><span>{t('premiumAiToday')}</span><b>{plan.ai.used} / {plan.ai.limit}</b></div>{bar(plan.ai.used, plan.ai.limit)}</div>
          <div><div className="flex justify-between text-sm"><span>{t('premiumStorage')}</span><b>{fmtBytes(plan.storage.used)} / {fmtBytes(plan.storage.limit)}</b></div>{bar(plan.storage.used, plan.storage.limit)}</div>
        </section>
      )}
      <section className="card-surface rounded-3xl p-4">
        <div className="mb-1 flex text-xs font-bold"><span className="flex-1" /><span className="w-20 text-center opacity-60">{t('free')}</span><span className="w-20 text-center text-brand-600 dark:text-brand-300">Premium</span></div>
        {rows.map(([Icon, label, free, prem]) => (
          <div key={label} className="flex items-center py-2.5 text-sm">
            <Icon size={18} className="mr-3 shrink-0 opacity-60" /><span className="flex-1 font-semibold">{label}</span>
            <span className="w-20 text-center opacity-60">{free === '✓' ? <Check size={16} className="mx-auto" /> : free ?? <Minus size={16} className="mx-auto" />}</span>
            <span className="w-20 text-center font-extrabold text-brand-600 dark:text-brand-300">{prem === '✓' ? <Check size={18} className="mx-auto" /> : prem}</span>
          </div>
        ))}
      </section>
      {!plan?.premium && (
        <section className="card-surface space-y-3 rounded-3xl p-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border-2 border-brand-500 bg-brand-500/10 p-3"><p className="flex items-center gap-2 font-bold">{t('premiumYearly')}<span className="rounded-full bg-emerald-500 px-2 py-0.5 text-[10px] font-extrabold text-white">-40%</span></p><p className="mt-1 text-lg font-extrabold">349 000 so‘m</p><p className="text-xs opacity-60">{t('perYear')}</p></div>
            <div className="rounded-2xl border border-ink-900/10 p-3 dark:border-white/10"><p className="font-bold">{t('premiumMonthly')}</p><p className="mt-1 text-lg font-extrabold">49 000 so‘m</p><p className="text-xs opacity-60">{t('perMonth')}</p></div>
          </div>
          <p className="flex items-start gap-2 text-sm"><Smartphone size={18} className="mt-0.5 shrink-0 text-brand-500" />{t('premiumWebHow')}</p>
          <a href={PLAY_URL} target="_blank" rel="noreferrer"><Button block size="lg" icon={<Award size={18} />}>{t('premiumOpenPlay')}</Button></a>
        </section>
      )}
    </div>
  );
}

/** Profile banner linking to the Premium page. */
export function PremiumBanner() {
  const { t } = useT();
  const plan = usePlan();
  if (!plan) return null;
  return (
    <Link to="/premium" className={cx('flex items-center gap-3 rounded-3xl p-4', plan.premium ? 'bg-brand-500/10' : 'bg-gradient-to-br from-brand-500 via-violet-500 to-fuchsia-500 text-white')}>
      <Award size={26} className={plan.premium ? 'text-brand-500' : ''} />
      <div className="min-w-0 flex-1"><p className="font-extrabold">{plan.premium ? 'Yodla Premium ✓' : t('premiumGet')}</p><p className="truncate text-xs opacity-80">{plan.premium ? t('premiumActiveShort') : t('premiumTaglineShort')}</p></div>
      <ChevronRight size={20} className="opacity-70" />
    </Link>
  );
}

/** "Free limit reached" dialog, opened by askPremium('reviews' | 'create'). */
export function LimitHost() {
  const { t } = useT();
  const [ask, close] = useLimitAsk();
  return (
    <Sheet open={!!ask} onClose={close}>
      <div className="space-y-3 pb-2 text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-3xl bg-brand-500/12 text-brand-500"><Award size={28} /></span>
        <h3 className="text-xl font-extrabold">{t(ask === 'reviews' ? 'limitReviewsTitle' : 'limitCreateTitle')}</h3>
        <p className="text-sm opacity-70">{t(ask === 'reviews' ? 'limitReviewsText' : 'limitCreateText')}</p>
        <Button block size="lg" icon={<Award size={18} />} onClick={() => { close(); window.location.hash = '#/premium'; }}>{t('premiumGet')}</Button>
        <Button block variant="ghost" onClick={close}>{t('later')}</Button>
      </div>
    </Sheet>
  );
}

const AD_CLIENT = import.meta.env.VITE_ADSENSE_CLIENT as string | undefined;
const AD_SLOT = import.meta.env.VITE_ADSENSE_SLOT as string | undefined;
/** Google AdSense banner pinned above the bottom navigation, free plan only (needs VITE_ADSENSE_CLIENT + VITE_ADSENSE_SLOT). */
export function AdBar() {
  const plan = usePlan();
  const show = !!AD_CLIENT && !!AD_SLOT && !!plan && !plan.premium;
  useEffect(() => {
    if (!show) return;
    if (!document.getElementById('adsbygoogle-js')) {
      const s = document.createElement('script');
      s.id = 'adsbygoogle-js'; s.async = true; s.crossOrigin = 'anonymous';
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${AD_CLIENT}`;
      document.head.appendChild(s);
    }
    try { ((window as unknown as { adsbygoogle: unknown[] }).adsbygoogle ||= []).push({}); } catch { /* blocked */ }
  }, [show]);
  if (!show) return null;
  return (
    <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 flex justify-center bg-white/90 py-1 backdrop-blur lg:bottom-0 lg:left-64 dark:bg-ink-900/90">
      <ins className="adsbygoogle" style={{ display: 'inline-block', width: 320, height: 50 }} data-ad-client={AD_CLIENT} data-ad-slot={AD_SLOT} />
    </div>
  );
}
