/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { IconDice5, IconRefresh } from '@tabler/icons-react'
import { type Dispatcher } from 'tea-cup-fp'

import {
  FALLBACK_NAME,
  NAME_MAX_LENGTH,
  PICTURE_SIZE,
  type ProfileModel,
  type ProfileMsg,
  pictureOf,
} from './profile'

const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-xs'

// The picture of a profile: a mirrored grid of cells in one hue, drawn from
// its seed
export const profilePictureView = ({
  seed,
  size,
}: {
  seed: number
  size: string
}) => {
  const picture = pictureOf(seed)
  // One cell of room around the grid
  const box = PICTURE_SIZE + 2
  return (
    <svg
      viewBox={`0 0 ${box} ${box}`}
      width={size}
      height={size}
      aria-hidden='true'
      className='shrink-0 rounded-[22%]'
      shapeRendering='crispEdges'
    >
      <rect width={box} height={box} fill={`hsl(${picture.hue} 70% 92%)`} />
      {picture.cells.flatMap((row, y) =>
        row.map((filled, x) =>
          filled ? (
            <rect
              key={`${x}-${y}`}
              x={x + 1}
              y={y + 1}
              width={1}
              height={1}
              fill={`hsl(${picture.hue} 60% 45%)`}
            />
          ) : null,
        ),
      )}
    </svg>
  )
}

// The picture and the name of this reader, each with a button for a new
// random one
export const profileContentView = ({
  model,
  dispatch,
}: {
  model: ProfileModel
  dispatch: Dispatcher<ProfileMsg>
}) => (
  <div className='flex items-start gap-4'>
    <div className='flex flex-col items-center gap-2'>
      {profilePictureView({ seed: model.seed, size: '4.5rem' })}
      <button
        type='button'
        onClick={() => dispatch({ _tag: 'NewPicture' })}
        className={BUTTON}
      >
        <IconRefresh size='0.875rem' />
        New picture
      </button>
    </div>
    <div className='flex min-w-0 flex-1 flex-col gap-2'>
      <label htmlFor='profile-name' className='text-xs font-medium'>
        Name
      </label>
      <div className='flex gap-1.5'>
        <input
          id='profile-name'
          type='text'
          autoComplete='off'
          maxLength={NAME_MAX_LENGTH}
          placeholder={FALLBACK_NAME}
          value={model.name}
          onChange={(event) =>
            dispatch({ _tag: 'SetName', name: event.target.value })
          }
          className='border-theme-line focus:border-theme-text-muted min-w-0 flex-1 rounded-md border bg-transparent px-2 py-1 text-sm outline-none'
        />
        <button
          type='button'
          aria-label='A new random name'
          title='A new random name'
          onClick={() => dispatch({ _tag: 'NewName' })}
          className={BUTTON}
        >
          <IconDice5 size='0.875rem' />
        </button>
      </div>
      <p className='text-theme-text-muted text-xs'>
        Shown in the title of the page and in the name of an exported file, to
        tell your readers apart (one for work, one for personal).
      </p>
    </div>
  </div>
)
