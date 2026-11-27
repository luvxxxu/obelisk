import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { Switch } from './Switch';

function Controlled({ initial, label, onChange, disabled }: { initial: boolean; label: string; onChange?: (v: boolean) => void; disabled?: boolean }) {
  const [on, setOn] = useState(initial);
  return (
    <Switch
      checked={on}
      label={label}
      disabled={disabled}
      onChange={(v) => {
        setOn(v);
        onChange?.(v);
      }}
    />
  );
}

function SettingRow({ id, title, help, initial, disabled }: { id: string; title: string; help: string; initial: boolean; disabled?: boolean }) {
  const [on, setOn] = useState(initial);
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
      <div style={{ flex: 1, display: 'grid', gap: 2 }}>
        <span id={id} style={{ fontSize: 'var(--fs-base)', fontWeight: 500 }}>
          {title}
        </span>
        <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--text-2)' }}>{help}</span>
      </div>
      <Switch checked={on} onChange={setOn} aria-labelledby={id} disabled={disabled} />
    </div>
  );
}

const meta = {
  title: '컴포넌트/Switch',
  component: Switch,
  args: { checked: true, label: '마감 알림', onChange: fn() },
  render: (args) => <Controlled initial={args.checked} label={args.label ?? ''} onChange={args.onChange} disabled={args.disabled} />,
  parameters: {
    docs: {
      description: {
        component:
          '켜고 끄는 스위치(`role="switch"`). 누르는 즉시 적용되는 설정에 씁니다. 켜지면 주 잉크색(라이트에서 검정, 다크에서 흰색)이 되고, 초록 같은 의미 색은 쓰지 않습니다. 이름은 `label`이나 옆 글자의 `aria-labelledby`로 줍니다. 저장 버튼을 눌러야 적용되는 폼 안의 선택이나 여러 개 중 고르기에는 쓰지 않습니다.',
      },
    },
  },
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof meta>;

export const On: Story = { name: '켜짐' };

export const Off: Story = { name: '꺼짐', args: { checked: false } };

export const Disabled: Story = {
  name: '바꿀 수 없음',
  render: () => (
    <div style={{ display: 'flex', gap: 16 }}>
      <Controlled initial label="켜진 채 잠김" disabled />
      <Controlled initial={false} label="꺼진 채 잠김" disabled />
    </div>
  ),
};

export const SettingsList: Story = {
  name: '설정 목록',
  render: () => (
    <div style={{ width: 420 }}>
      <SettingRow id="s-due" title="마감 알림" help="마감 하루 전 오전 9시에 알려 드려요." initial />
      <SettingRow id="s-slip" title="지연 알림" help="다른 작업 때문에 마감이 밀리면 바로 알려 드려요." initial />
      <SettingRow id="s-weekly" title="주간 요약" help="월요일 아침에 지난주 완료와 이번 주 계획을 보내 드려요." initial={false} />
      <SettingRow
        id="s-mail"
        title="이메일로도 받기"
        help="서버에 메일 설정이 없어서 지금은 쓸 수 없어요. 관리자에게 SMTP 설정을 요청해 주세요."
        initial={false}
        disabled
      />
    </div>
  ),
};
