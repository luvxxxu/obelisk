'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, type ReactNode } from 'react';
import { cx } from '@/lib/format';
import { useApp } from '@/lib/store';
import s from './settings.module.css';

/** Tabs shared by the settings pages. "조직" shows while an organization is open. */
export function SettingsNav() {
  const pathname = usePathname();
  const { workspace } = useApp();
  const tabs: { href: string; label: string }[] = [
    { href: '/settings', label: '일반' },
    ...(workspace?.kind === 'org' ? [{ href: '/settings/org', label: '조직' }] : []),
    { href: '/settings/planning', label: '일정 계획' },
    { href: '/settings/ai', label: 'AI 연결' },
    { href: '/settings/jev', label: 'Jev' },
    { href: '/settings/webhooks', label: '웹훅' },
    { href: '/settings/migrate', label: '데이터 이전' },
  ];
  return (
    <nav className={s.nav} aria-label="설정 메뉴">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link key={t.href} href={t.href} className={s.navItem} aria-current={active ? 'page' : undefined}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** A settings section: 15px heading + muted lead (+ an action on the right), then rows or free content. */
export function SettingsSection({
  title,
  lead,
  action,
  children,
  className,
}: {
  title: ReactNode;
  lead?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section className={cx(s.section, className)} aria-labelledby={id}>
      <div className={s.sectionHead}>
        <div className={s.sectionHeadText}>
          <h2 id={id} className={s.sectionTitle}>
            {title}
          </h2>
          {lead && <p className={s.sectionLead}>{lead}</p>}
        </div>
        {action && <div className={s.sectionAction}>{action}</div>}
      </div>
      {children}
    </section>
  );
}
