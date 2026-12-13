import { stayRegister as L } from '@/locales/stayRegister.vi';
import type { StayRegisterKind } from '@/shared/enums/generated';

export type StayScreen = 'list' | 'create' | 'view' | 'edit';

/** The frame of the register screens: the title of the screen addressed. The list and the form replace it. */
export default function StayRegisterTitlePage({ register, screen }: { register: StayRegisterKind; screen: StayScreen }) {
  return (
    <div className="p-4">
      <h1 className="text-xl font-semibold text-slate-800">{L.titles[register][screen]}</h1>
    </div>
  );
}
