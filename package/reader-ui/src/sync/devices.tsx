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
  SETTING_GROUPS,
  SETTING_NAMES,
  type SettingName,
  type SettingsSyncModel,
  type SettingsSyncMsg,
  devicesOf,
  isOwn,
  settingLabel,
} from './settings'
import { BUTTON, CARD, cardTitleView } from './view'

// The devices of a sync key and the settings this one keeps for itself,
// in the Sync section of the settings of the apps, under the key card,
// while the key is on (`reader-ui/sync/settings`)

export interface ListedDevice {
  id: string
  name: string
  // This device
  here: boolean
}

export interface DevicesShown {
  devices: ListedDevice[]
  // The account settings this device keeps for itself
  own: SettingName[]
}

const ListedDeviceEq: EqClass.Eq<ListedDevice> = EqClass.struct<ListedDevice>({
  id: S.Eq,
  name: S.Eq,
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
      <span className='text-theme-text-muted text-xs'>This device</span>
    </li>
  ) : (
    <li key={device.id} className='flex items-center gap-2'>
      <span className='min-w-0 flex-1 truncate text-xs'>{device.name}</span>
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
  dispatch,
}: {
  shown: DevicesShown
  dispatch: Dispatcher<SettingsSyncMsg>
}) => (
  <>
    <div className={CARD}>
      {cardTitleView(<IconDevices size='1rem' />, 'Devices')}
      <p className='text-theme-text-muted text-xs'>
        Each device of the key keeps its name, the layout of its panels and the
        settings it keeps for itself. Set up like this gives this device the
        layout and the settings of another one.
      </p>
      <ul className='flex flex-col gap-2'>
        {shown.devices.map((device) => deviceRowView(device, dispatch))}
      </ul>
    </div>
    <div className={CARD}>
      {cardTitleView(<IconAdjustments size='1rem' />, 'Kept on this device')}
      <p className='text-theme-text-muted text-xs'>
        The look and the reading settings are the same on every device of the
        key. Switch one on to keep its own value here: a change on another
        device does not reach it. Switch it off to take the value of the account
        again.
      </p>
      {SETTING_GROUPS.map((group) => (
        <div
          key={group.title}
          role='group'
          aria-label={group.title}
          className='flex flex-col gap-2'
        >
          <h4 className='text-theme-text-muted text-xs font-semibold'>
            {group.title}
          </h4>
          {group.names.map((name) => (
            <div key={name}>
              {switchView({
                label: settingLabel(name),
                on: shown.own.includes(name),
                onChange: (own) => dispatch({ _tag: 'SetOwn', name, own }),
              })}
            </div>
          ))}
        </div>
      ))}
    </div>
  </>
)
