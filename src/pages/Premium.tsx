import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Award, Sparkles, Image as ImageIcon, Network, Layers, RefreshCw, Smartphone, Check, Minus, ChevronRight } from 'lucide-react';
import { useT } from '../lib/i18n';
import { usePlan, loadPlan, fmtBytes, PLAY_URL } from '../lib/premium';
import { Button, IconButton, PageHeader } from '../components/ui';
import { cx } from '../lib/util';

/** Yodla Premium on the web: status and usage. Subscriptions are sold in the Android app (Google Play). */
export function PremiumPage() {
  const { t, locale } = useT();
  const nav = useNavigate();
  const plan = usePlan();
  useEffect(() => { loadPlan(); }, []);
  const rows: [typeof Sparkles, string, string | null, string][] = [
    [Sparkles, t('premiumAiPerDay'), '10', '300'],
    [ImageIcon, t('premiumImages'), '100 MB', '5 GB'],
    [Network, 'Claude · ChatGPT · Gemini', null, '✓'],
    [Layers, t('premiumUnlimited'), '✓', '✓'],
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
