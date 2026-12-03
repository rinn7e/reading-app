/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconAdjustments, IconDevices } from '@tabler/icons-react'
import * as A from 'fp-ts/Array'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { type Dispatcher } from 'tea-cup-fp'

import { switchView } from '../settings/view'
import {
  DEVICE_NAME_MAX,
  type DeviceKind,
  SETTING_GROUPS,
  SETTING_NAMES,
  type SettingName,
  type SettingsSyncModel,
  type SettingsSyncMsg,
  devicesOf,
  isOwn,
  kindName,
  kindPlural,
  settingLabel,
} from './settings'
import { BUTTON, CARD, cardTitleView } from './view'

// The devices of a sync key and the settings this one keeps for itself,
// in the Sync section of the settings of the apps, under the key card,
// while the key is on (`reader-ui/sync/settings`)

export interface ListedDevice {
  id: string
  name: string
  kind: DeviceKind
  // This device
  here: boolean
}

export interface DevicesShown {
  // This device first (`devicesOf`), whose kind says which reading
  // settings it shares
  devices: ListedDevice[]
  // The shared settings this device keeps for itself
  own: SettingName[]
}

const ListedDeviceEq: EqClass.Eq<ListedDevice> = EqClass.struct<ListedDevice>({
  id: S.Eq,
  name: S.Eq,
  kind: S.Eq,
  here: B.Eq,
})

export const DevicesShownEq: EqClass.Eq<DevicesShown> =
  EqClass.struct<DevicesShown>({
    devices: A.getEq(ListedDeviceEq),
    own: A.getEq(S.Eq),
  })

// What the Sync section shows of the settings, none while the key is off
// or this device has no id yet
export const devicesShownOf = (
  model: SettingsSyncModel,
  keyOn: boolean,
): DevicesShown | null =>
  keyOn && model.device !== null
    ? {
        devices: devicesOf(model),
        own: SETTING_NAMES.filter((name) => isOwn(model, name)),
      }
    : null

const deviceRowView = (
  device: ListedDevice,
  dispatch: Dispatcher<SettingsSyncMsg>,
) =>
  device.here ? (
    <li key={device.id} className='flex items-center gap-2'>
      {/* Renamed once left (or Enter), so typing never waits on a step */}
      <input
        key={device.name}
        type='text'
        defaultValue={device.name}
        aria-label='Name of this device'
        maxLength={DEVICE_NAME_MAX}
        onBlur={(event) => {
          const field = event.currentTarget
          const name = field.value.trim()
          // An empty name is refused, and spaces around one are dropped:
          // the field shows the name the device keeps
          if (name === '' || name === device.name) {
            field.value = device.name
          } else {
            dispatch({ _tag: 'Rename', name })
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur()
          }
        }}
        className='border-theme-line bg-theme-bg min-w-0 flex-1 rounded-md border px-2 py-1 text-xs'
      />
      <span className='text-theme-text-muted text-xs'>
        This device, {kindName(device.kind).toLowerCase()}
      </span>
    </li>
  ) : (
    <li key={device.id} className='flex items-center gap-2'>
      <span className='min-w-0 flex-1 truncate text-xs'>{device.name}</span>
      <span className='text-theme-text-muted text-xs'>
        {kindName(device.kind)}
      </span>
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'SetUpLike', id: device.id })}
        // The name holds the words shown, then the device
        aria-label={`Set up like this: ${device.name}`}
        className={BUTTON}
      >
        Set up like this
      </button>
    </li>
  )

export const devicesView = ({
  shown,
  pages,
  contents,
  dispatch,
}: {
  shown: DevicesShown
  // Whether the app reads in pages: an app that reads every text as a
  // scroll offers no Mode, so it has no switch to keep one here
  pages: boolean
  // Whether the app shows the contents of a book: an app with none offers
  // no switch of the chapters missing from them, so it has none here
  contents: boolean
  dispatch: Dispatcher<SettingsSyncMsg>
}) => {
  // The kind of this device, listed first: the reading settings it shares
  const kind: DeviceKind =
    shown.devices.find((device) => device.here)?.kind ?? 'computer'
  return (
    <>
      <div className={CARD}>
        {cardTitleView(<IconDevices size='1rem' />, 'Devices')}
        <p className='text-theme-text-muted text-xs'>
          Each device of the key keeps its name, the layout of its panels and
          the settings it keeps for itself. Set up like this gives this device
          the layout and the settings of another one, the reader settings only
          from a device of the same kind.
        </p>
        <ul className='flex flex-col gap-2'>
          {shown.devices.map((device) => deviceRowView(device, dispatch))}
        </ul>
      </div>
      <div className={CARD}>
        {cardTitleView(<IconAdjustments size='1rem' />, 'Kept on this device')}
        <p className='text-theme-text-muted text-xs'>
          The look is the same on every device of the key, and the reader
          settings on every {kindName(kind).toLowerCase()} of the key: the{' '}
          {kindPlural(kind === 'phone' ? 'computer' : 'phone')} keep their own.
          Switch one on to keep its own value here: a change on another device
          does not reach it. Switch it off to take the shared value again.
        </p>
        {SETTING_GROUPS.map((group) => {
          // The reader group names the kind whose settings it shares
          const title = group.perKind
            ? `${group.title} (${kindPlural(kind)})`
            : group.title
          return (
            <div
              key={group.title}
              role='group'
              aria-label={title}
              className='flex flex-col gap-2'
            >
              <h4 className='text-theme-text-muted text-xs font-semibold'>
                {title}
              </h4>
              {group.names
                .filter(
                  (name) =>
                    (pages || name !== 'reading.mode') &&
                    (contents || name !== 'addMissingChapters'),
                )
                .map((name) => (
                  <div key={name}>
                    {switchView({
                      label: settingLabel(name),
                      on: shown.own.includes(name),
                      onChange: (own) =>
                        dispatch({ _tag: 'SetOwn', name, own }),
                    })}
                  </div>
                ))}
            </div>
          )
        })}
      </div>
    </>
  )
}
