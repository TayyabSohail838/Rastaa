'use client'
import { useApp } from '@/lib/store'
import type { Cost, Prefs } from '@/lib/types'
import { Choice, Switch } from '../ui'

type Value = { gender: Prefs['gender']; verifiedOnly: boolean; sameUni: boolean; cost: Cost['type']; amount: string }

/** Who you ride with and how you split the cost. Used for a post and for your defaults. */
export function PrefFields({ value: v, onChange, amountError }: { value: Value; onChange: (v: Partial<Value>) => void; amountError?: string }) {
  const { gender, uni } = useApp((s) => s.profile)
  return (
    <div className="space-y-5">
      <div>
        <p className="mb-2 font-semibold">Ride with</p>
        <Choice
          label="Ride with" value={v.gender} onChange={(g) => onChange({ gender: g })}
          options={[{ value: 'any', label: 'Anyone' }, { value: 'women', label: 'Women only', disabled: gender !== 'female' }, { value: 'men', label: 'Men only', disabled: gender !== 'male' }]}
        />
        <p className="mt-2 text-sm text-mute">{gender ? 'Women-only rides are for women, men-only rides are for men.' : 'Add your gender in Profile to use women-only or men-only rides.'}</p>
      </div>
      <div>
        <Switch checked={v.verifiedOnly} onChange={(on) => onChange({ verifiedOnly: on })}>Verified students only</Switch>
        {v.verifiedOnly && <Switch checked={v.sameUni && !!uni} disabled={!uni} onChange={(on) => onChange({ sameUni: on })}>{uni ? `Only from ${uni}` : 'Same university (verify yours in Profile first)'}</Switch>}
      </div>
      <div>
        <p className="mb-2 font-semibold">Cost</p>
        <Choice label="Cost" value={v.cost} onChange={(c) => onChange({ cost: c })} options={[{ value: 'free', label: 'Free' }, { value: 'split', label: 'Split fuel' }, { value: 'fixed', label: 'Fixed amount' }]} />
        {v.cost === 'fixed' && (
          <div className="mt-3">
            <label className="flex items-center gap-3 font-medium">Rs
              <input className="input w-32" inputMode="numeric" value={v.amount} aria-invalid={!!amountError} onChange={(e) => onChange({ amount: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
            </label>
            {amountError && <p role="alert" className="mt-1.5 text-sm font-medium text-[#b62a10]">{amountError}</p>}
          </div>
        )}
      </div>
    </div>
  )
}
