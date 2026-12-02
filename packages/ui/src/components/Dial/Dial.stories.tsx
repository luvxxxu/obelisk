import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Dial } from './Dial';

/** What a backward-planning dial turns through: each click drops one more optional task. */
const LADDER = [0.43, 0.58, 0.75, 0.86, 0.9, 0.97, 0.98];
const TARGET = 0.85;
const pct = (p: number) => `${Math.round(p * 100)}%`;

const readout = { fontSize: 24, fontWeight: 600, letterSpacing: '-0.02em', fontVariantNumeric: 'tabular-nums', color: 'var(--text)', lineHeight: 1 } as const;
const sub = { fontSize: 'var(--fs-2xs)', color: 'var(--text-3)' } as const;

function Turning({ size }: { size?: number }) {
  const [v, setV] = useState(0);
  const enough = LADDER.findIndex((p) => p >= TARGET);
  return (
    <Dial
      value={v}
      max={LADDER.length - 1}
      onChange={setV}
      ticks={LADDER.map((p) => (p >= TARGET ? 'on' : 'off'))}
      mark={enough}
      size={size}
      label="뺄 작업 수"
      valueText={(k) => `${k}단계 · ${pct(LADDER[k]!)}`}
    >
      <span style={readout}>{pct(LADDER[v]!)}</span>
      <span style={sub}>12/8까지</span>
    </Dial>
  );
}

const meta = {
  title: '컴포넌트/Dial',
  component: Dial,
  args: { value: 0, max: 6, onChange: () => {}, label: '뺄 작업 수' },
  parameters: {
    docs: {
      description: {
        component:
          '눈금이 있는 다이얼(`role="slider"`). 몇 단계 중 하나를 고르는 값에 씁니다. 역산 플래닝에서는 덜 중요한 작업을 하나씩 빼는 단계를 돌립니다. 둘레를 끌거나 눈금을 누르거나, 포커스가 있을 때 화살표·Home/End·스크롤로 돌립니다. 멈추는 곳은 눈금뿐이고 사이에 서지 않아요. `ticks`로 기준에 닿는 단계는 잉크, 못 닿는 단계는 옅은 회색으로 그리고, `mark`로 처음 닿는 단계를 길게 표시합니다. 가운데에는 `children`으로 읽을 값을 둡니다. 숫자는 세지 않고 바로 바뀝니다.',
      },
    },
  },
} satisfies Meta<typeof Dial>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  name: '돌려 보기',
  render: () => <Turning />,
};

export const Small: Story = {
  name: '작게',
  render: () => <Turning size={112} />,
};

export const Nothing: Story = {
  name: '돌릴 게 없을 때',
  render: () => (
    <Dial value={0} max={0} onChange={() => {}} ticks={['on']} label="뺄 작업 수" disabled>
      <span style={readout}>92%</span>
      <span style={sub}>이미 충분해요</span>
    </Dial>
  ),
};
