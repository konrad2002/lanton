import { useState } from 'react';
import type { Person } from '../../shared/types.ts';
import { eventDays } from '../../shared/util.ts';
import { useSlice } from './live.ts';
import { preparePhoto } from './photo.ts';
import { cx, Field, teamVars, toast } from './ui.tsx';

export interface ProfileInput {
  name: string;
  nickname: string | null;
  teamId: number | null;
  steam: string;
  days: string[];
  /** undefined keeps the current picture. */
  photo: string | null | undefined;
}

export const emptyProfile = (p?: Person): ProfileInput => ({
  name: p?.name ?? '',
  nickname: p?.nickname ?? null,
  teamId: p?.teamId ?? null,
  steam: p?.steamId ?? '',
  days: p?.days ?? [],
  photo: undefined,
});

export function ProfileFields({
  value: v,
  onChange,
  current,
  teamChoice = true,
}: {
  value: ProfileInput;
  onChange: (v: ProfileInput) => void;
  current?: Person | undefined;
  teamChoice?: boolean;
}) {
  const teams = useSlice('teams');
  const days = eventDays(useSlice('settings'));
  const [loading, setLoading] = useState(false);
  const set = (patch: Partial<ProfileInput>) => onChange({ ...v, ...patch });
  const picture = v.photo === undefined ? current?.photo : v.photo;
  const selected = v.days.length === 0 ? days : v.days;

  return (
    <>
      <div className="photo-pick">
        <label>
          {picture ? <img src={picture} alt="Dein Bild" /> : <span>{loading ? '…' : '📷'}</span>}
          <input
            type="file"
            accept="image/*"
            aria-label="Foto auswählen"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setLoading(true);
              try {
                set({ photo: await preparePhoto(file) });
              } catch (err) {
                toast((err as Error).message, 'error');
              }
              setLoading(false);
            }}
          />
        </label>
        <p>
          <b>{picture ? 'Antippen zum Ändern' : 'Foto machen oder auswählen'}</b>
          <small>Erscheint auf dem Beamer. Ohne Foto nehmen wir dein Steam-Bild.</small>
        </p>
      </div>
      <Field label="Name">
        <input
          value={v.name}
          maxLength={40}
          required
          autoComplete="given-name"
          onChange={(e) => set({ name: e.target.value })}
        />
      </Field>
      <Field label="Spielername (optional)" hint="Wird statt des Namens angezeigt.">
        <input
          value={v.nickname ?? ''}
          maxLength={24}
          onChange={(e) => set({ nickname: e.target.value || null })}
        />
      </Field>
      {teamChoice && (
        <fieldset className="choices">
          <legend>Team</legend>
          {[...teams, null].map((t) => (
            <button
              key={t?.id ?? 0}
              type="button"
              className={cx('choice', v.teamId === (t?.id ?? null) && 'on')}
              aria-pressed={v.teamId === (t?.id ?? null)}
              style={t ? teamVars(t) : undefined}
              onClick={() => set({ teamId: t?.id ?? null })}
            >
              {t?.name ?? 'Noch offen'}
            </button>
          ))}
        </fieldset>
      )}
      {days.length > 1 && (
        <fieldset className="choices">
          <legend>An welchen Tagen bist du da?</legend>
          {days.map((d) => {
            const on = selected.includes(d);
            return (
              <button
                key={d}
                type="button"
                className={cx('choice', on && 'on')}
                aria-pressed={on}
                onClick={() => {
                  const next = on ? selected.filter((x) => x !== d) : [...selected, d].sort();
                  if (next.length > 0) set({ days: next.length === days.length ? [] : next });
                }}
              >
                {new Date(`${d}T12:00`).toLocaleDateString('de-DE', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                })}
              </button>
            );
          })}
        </fieldset>
      )}
      <Field
        label="Steam-Profil (optional)"
        hint="Link zum Profil oder Steam-ID. Damit alle sehen, was du spielst, müssen Profil und Spieldetails in Steam öffentlich sein."
      >
        <input
          value={v.steam}
          maxLength={200}
          autoCapitalize="none"
          autoCorrect="off"
          placeholder="steamcommunity.com/id/…"
          onChange={(e) => set({ steam: e.target.value })}
        />
      </Field>
    </>
  );
}
