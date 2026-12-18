'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Avatar, Button, Combobox, Icon, Input, Segment, SegmentedControl, SettingRow, type IconName } from 'noon-ui';
import { PhotoField } from '@/components/PhotoField';
import { Page, ViewHeader } from '@/components/View';
import { api, upload } from '@/lib/api';
import { load, reset, setUser, useApp } from '@/lib/store';
import { toast } from '@/lib/toast';
import { applyThemePref, modCombo } from '@/lib/ui-helpers';
import { setUi } from '@/lib/ui-state';
import type { User } from '@obelisk/core';
import { DeleteAccountDialog } from './DeleteAccount';
import { EmailRow } from './EmailRow';
import { SettingsNav, SettingsSection } from './SettingsNav';
import s from './settings.module.css';

type Theme = 'system' | 'light' | 'dark';

const THEMES: { value: Theme; label: string; icon: IconName }[] = [
  { value: 'system', label: '시스템', icon: 'monitor' },
  { value: 'light', label: '라이트', icon: 'sun' },
  { value: 'dark', label: '다크', icon: 'moon' },
];

export default function SettingsPage() {
  const { user } = useApp();
  const router = useRouter();
  const [name, setName] = useState(user?.name ?? '');
  const [tz, setTz] = useState(user?.timezone ?? 'Asia/Seoul');
  const [theme, setTheme] = useState<Theme>('system');
  const [searchKey, setSearchKey] = useState('⌘K');
  const [deleting, setDeleting] = useState(false);
  const zones = useMemo(() => {
    let list: string[];
    try {
      list = (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone');
    } catch {
      list = ['Asia/Seoul', 'UTC'];
    }
    // A saved zone the browser doesn't list (an alias) still shows as picked.
    if (user?.timezone && !list.includes(user.timezone)) list = [user.timezone, ...list];
    // "los angeles" finds America/Los_Angeles.
    return list.map((z) => ({ value: z, label: z, keywords: z.replace(/[_/]/g, ' ') }));
  }, [user?.timezone]);

  useEffect(() => {
    try {
      const t = localStorage.getItem('obelisk-theme');
      if (t === 'light' || t === 'dark') setTheme(t);
    } catch {}
  }, []);

  // Display only: keep the selector in sync when the theme is changed elsewhere (sidebar user menu).
  useEffect(() => {
    const el = document.documentElement;
    const mo = new MutationObserver(() => {
      const t = el.dataset.theme;
      setTheme(t === 'light' || t === 'dark' ? t : 'system');
    });
    mo.observe(el, { attributes: true, attributeFilter: ['data-theme'] });
    return () => mo.disconnect();
  }, []);

  useEffect(() => setSearchKey(modCombo('K')), []);

  const applyTheme = (t: Theme, el?: HTMLElement) => {
    setTheme(t);
    const r = el?.getBoundingClientRect();
    applyThemePref(t, r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : undefined);
  };

  const save = async () => {
    try {
      const { user: u } = await api<{ user: User }>('PATCH', '/api/auth/me', { name: name.trim(), timezone: tz });
      setUser(u);
      await load(true);
      toast.success('저장했어요');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const dirty = name.trim() !== user?.name || tz !== user?.timezone;

  // A new photo shows up everywhere at once: the sidebar from `user`, lists and assignees after the reload.
  const savePhoto = async (blob: Blob) => {
    const { user: u } = await upload<{ user: User }>('PUT', '/api/auth/me/avatar', blob);
    setUser(u);
    await load(true);
    toast.success('프로필 사진을 바꿨어요');
  };

  const removePhoto = async () => {
    const { user: u } = await api<{ user: User }>('DELETE', '/api/auth/me/avatar');
    setUser(u);
    await load(true);
    toast.success('프로필 사진을 지웠어요');
  };

  return (
    <Page>
      <ViewHeader title="설정">
        <SettingsNav />
      </ViewHeader>

      <div className={s.stack}>
        {/* ───────── profile */}
        <SettingsSection title="프로필" lead="사진, 이름, 시간대를 바꿀 수 있어요.">
          <SettingRow
            title="사진"
            description="이름 옆, 담당자, 활동 기록에 보여요. 고른 사진을 원 안에 맞춰 잘라 저장해요."
            control={
              <div role="group">
                <PhotoField
                  preview={<Avatar name={name || user?.name} src={user?.avatarUrl} size="xl" />}
                  hasPhoto={!!user?.avatarUrl}
                  editable
                  editorTitle="프로필 사진"
                  editorDescription="원 안에 보이는 부분만 저장돼요."
                  onSave={savePhoto}
                  onRemove={removePhoto}
                />
              </div>
            }
          />
          <SettingRow title="이름" control={<Input className={s.field} value={name} onChange={(e) => setName(e.target.value)} />} />
          <EmailRow user={user} />
          <SettingRow
            title="시간대"
            description="‘오늘’과 기한 지남 판단, AI 도구가 받는 날짜가 이 시간대를 기준으로 해요."
            control={
              <Combobox
                className={s.field}
                label="시간대"
                options={zones}
                value={tz}
                onChange={setTz}
                searchPlaceholder="시간대 검색"
              />
            }
          />
          <div className={s.footer}>
            <span className={s.footerNote} data-dirty={dirty}>
              {dirty ? '저장하지 않은 변경 사항이 있어요' : '바꾸면 저장 버튼이 켜져요'}
            </span>
            <Button variant="primary" disabled={!dirty} onClick={() => void save()}>
              저장
            </Button>
          </div>
        </SettingsSection>

        {/* ───────── appearance + keyboard */}
        <SettingsSection title="화면" lead="테마는 바로 적용되고 이 브라우저에 저장돼요.">
          <SettingRow
            title="테마"
            description="‘시스템’은 기기의 라이트 · 다크 설정을 따라가요."
            control={
              <SegmentedControl role="group">
                {THEMES.map((t) => (
                  <Segment
                    key={t.value}
                    type="button"
                    aria-pressed={theme === t.value}
                    onClick={(e) => applyTheme(t.value, e.currentTarget)}>
                    <Icon name={t.icon} size={15} />
                    {t.label}
                  </Segment>
                ))}
              </SegmentedControl>
            }
          />
          <SettingRow
            title="키보드 단축키"
            description={
              <span className={s.keys}>
                <kbd>N</kbd> 새 작업 · <kbd>{searchKey}</kbd> 검색 · <kbd>?</kbd> 전체 목록
              </span>
            }
            controlName="own"
            control={
              <Button variant="outline" size="sm" type="button" onClick={() => setUi({ shortcuts: true })}>
                단축키 보기
              </Button>
            }
          />
        </SettingsSection>

        {/* ───────── account */}
        <SettingsSection title="계정" lead={user?.email ? `${user.email} 계정으로 로그인되어 있어요.` : undefined}>
          <SettingRow
            title="로그아웃"
            description="이 기기에서 로그아웃해요. 작업은 그대로 남아 있어요."
            controlName="own"
            control={
              <Button variant="outline" size="sm"
                onClick={async () => {
                  await api('POST', '/api/auth/logout').catch(() => {});
                  reset();
                  router.replace('/login');
                }}>
                로그아웃
              </Button>
            }
          />
          <SettingRow
            title="계정 삭제"
            description="계정과 개인 공간의 모든 작업이 영구히 지워져요. 되돌릴 수 없어요."
            controlName="own"
            control={
              <Button variant="danger" size="sm" onClick={() => setDeleting(true)}>
                계정 삭제
              </Button>
            }
          />
        </SettingsSection>
      </div>
      <DeleteAccountDialog open={deleting} onClose={() => setDeleting(false)} />
    </Page>
  );
}
