/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { EqAlways } from '@rinn7e/tea-cup-prelude'
import { IconMinus, IconPlus, IconRestore } from '@tabler/icons-react'
import clsx from 'clsx'
import * as EqClass from 'fp-ts/Eq'
import * as B from 'fp-ts/boolean'
import * as S from 'fp-ts/string'
import { memo } from 'react'
import { type Dispatcher } from 'tea-cup-fp'

import { dialogOnView } from '../layout/view'
import { type Surface } from '../overlay/overlay'
import {
  FONT_SIZE,
  LINE_HEIGHT,
  POSITION,
  READING_FONTS,
  READING_FONT_NAME,
  type Reading,
  ReadingEq,
  type ReadingFont,
  type ReadingMode,
  type ReadingMsg,
  type ReadingWidth,
  canGrow,
  canShrink,
  readingFontFamily,
} from '../reading/reading'
import { formatText } from '../storage/schema'
import { SCROLLBAR_SMALL } from '../style'
import {
  ADD_MISSING_CHAPTERS,
  type ColorScheme,
  DEFAULT_THEME,
  FONT_SIZE_PX,
  THEMES,
  type ThemeModel,
  ThemeModelEq,
  type ThemeMsg,
  paletteOf,
} from '../theme/theme'
import { type TooltipContent } from '../tooltip/tooltip'
import { TooltipTrigger, tip } from '../tooltip/view'
import { type WorkerVersion, versionText, workerVersionText } from './version'

// The views of the settings the apps share: the steppers, choices and
// slider of the reading settings and of the Customize tab, the parts of a
// tab and the dialog that holds the tabs

const BUTTON =
  'border-theme-line hover:bg-theme-hover flex items-center justify-center gap-1.5 rounded-md border px-2.5 py-1 text-xs disabled:opacity-50'

// The settings of the reader, which change the article on screen at once
export const stepperView = ({
  label,
  value,
  onLess,
  onMore,
  canLess,
  canMore,
}: {
  label: string
  value: string
  onLess: () => void
  onMore: () => void
  canLess: boolean
  canMore: boolean
}) => (
  <div className='flex items-center gap-2'>
    <span className='flex-1 text-xs'>{label}</span>
    <button
      type='button'
      aria-label={`Less ${label.toLowerCase()}`}
      onClick={onLess}
      disabled={!canLess}
      className={BUTTON}
    >
      <IconMinus size='0.75rem' />
    </button>
    <span className='w-12 text-center text-xs tabular-nums'>{value}</span>
    <button
      type='button'
      aria-label={`More ${label.toLowerCase()}`}
      onClick={onMore}
      disabled={!canMore}
      className={BUTTON}
    >
      <IconPlus size='0.75rem' />
    </button>
  </div>
)

// A choice of a few, as a row of buttons, the one chosen solid
export const choiceView = <A extends string>({
  label,
  options,
  value,
  onChoose,
}: {
  label: string
  // `family` draws the label in a font of its own (the fonts of the reader)
  options: { value: A; label: string; family?: string }[]
  value: A
  onChoose: (value: A) => void
}) => (
  <div className='flex items-center gap-2'>
    <span className='flex-1 text-xs'>{label}</span>
    <div role='radiogroup' aria-label={label} className='flex gap-1'>
      {options.map((option) => (
        <button
          key={option.value}
          type='button'
          role='radio'
          aria-checked={option.value === value}
          onClick={() => onChoose(option.value)}
          style={
            option.family === undefined
              ? undefined
              : { fontFamily: option.family }
          }
          className={clsx(
            'rounded-md border px-2 py-1 text-xs',
            option.value === value
              ? 'bg-theme-accent text-theme-bg border-transparent'
              : 'border-theme-line hover:bg-theme-hover',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  </div>
)

// A setting that is on or off, as a switch at the end of its row, with a
// tooltip of a desktop where `tooltip` gives one (a mouse resting on the
// switch, `TooltipTrigger`)
export const switchView = ({
  label,
  on,
  onChange,
  tooltip,
}: {
  label: string
  on: boolean
  onChange: (on: boolean) => void
  // Its tooltip, with an id unique in the page
  tooltip?: { id: string; content: TooltipContent }
}) => {
  const control = (
    <button
      type='button'
      role='switch'
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      // The track is drawn inside the button, which taps on more than it
      // on a phone (`reader.css`); round, so its focus ring is the pill
      className='flex items-center justify-center rounded-full'
    >
      <span
        className={clsx(
          'flex h-5 w-9 items-center rounded-full border p-0.5',
          on
            ? 'bg-theme-accent justify-end border-transparent'
            : 'border-theme-line bg-theme-hover justify-start',
        )}
      >
        <span
          className={clsx(
            // Forced colors replace backgrounds: the thumb keeps a color of
            // the system, so its side still shows the state
            'size-3.5 rounded-full forced-colors:bg-[CanvasText]',
            on ? 'bg-theme-bg' : 'bg-theme-text-muted',
          )}
        />
      </span>
    </button>
  )
  return (
    <div className='flex items-center gap-2'>
      <span className='flex-1 text-xs'>{label}</span>
      {tooltip === undefined ? (
        control
      ) : (
        <TooltipTrigger id={tooltip.id} content={tooltip.content}>
          {control}
        </TooltipTrigger>
      )}
    </div>
  )
}

// Where the column sits, as a slider from the left edge to the right one;
// a double click or the reset button beside it puts it back in the middle
export const positionView = ({
  label,
  position,
  onChange,
}: {
  label: string
  position: number
  onChange: (position: number) => void
}) => (
  <div className='flex items-center gap-2'>
    <label htmlFor='reading-position' className='flex-1 text-xs'>
      {label}
    </label>
    <span aria-hidden='true' className='text-theme-text-muted text-xs'>
      Left
    </span>
    <input
      id='reading-position'
      type='range'
      min={POSITION.min}
      max={POSITION.max}
      step={POSITION.step}
      value={position}
      title='Double click to put it back in the middle'
      aria-valuetext={
        position === 0.5
          ? 'Middle'
          : `${Math.round(Math.abs(position - 0.5) * 200)}% to the ${position < 0.5 ? 'left' : 'right'}`
      }
      onChange={(event) => onChange(Number(event.target.value))}
      onDoubleClick={() => onChange(0.5)}
      // A slide along it moves the slider, not the page of a phone it is on
      data-drawer-no-drag=''
      // The slider takes the room the row has left
      className='accent-theme-accent w-28 min-w-0 shrink cursor-pointer'
    />
    <span aria-hidden='true' className='text-theme-text-muted text-xs'>
      Right
    </span>
    <button
      type='button'
      aria-label={`Reset ${label.toLowerCase()} to the middle`}
      title='Back to the middle'
      onClick={() => onChange(0.5)}
      disabled={position === 0.5}
      className='hover:bg-theme-hover text-theme-text-muted rounded-md p-1 disabled:opacity-30'
    >
      <IconRestore size='0.875rem' />
    </button>
  </div>
)

export const readingView = ({
  reading,
  focused,
  pages,
  send,
}: {
  reading: Reading
  // Whether focus mode is on: it has a position of its own
  focused: boolean
  // Whether the app lays its text out in pages, so it offers Swipe or
  // Scroll (`mode`)
  pages: boolean
  send: Dispatcher<ReadingMsg>
}) => {
  return (
    <div className='flex flex-col gap-3'>
      {pages &&
        choiceView<ReadingMode>({
          label: 'Mode',
          options: [
            { value: 'swipe', label: 'Swipe' },
            { value: 'scroll', label: 'Scroll' },
          ],
          value: reading.mode,
          onChoose: (mode) => send({ _tag: 'SetMode', mode }),
        })}
      {stepperView({
        label: 'Text size',
        value: `${reading.fontSize}px`,
        onLess: () => send({ _tag: 'FontSizeBy', step: -1 }),
        onMore: () => send({ _tag: 'FontSizeBy', step: 1 }),
        canLess: canShrink(reading.fontSize, FONT_SIZE),
        canMore: canGrow(reading.fontSize, FONT_SIZE),
      })}
      {stepperView({
        label: 'Line spacing',
        value: reading.lineHeight.toFixed(1),
        onLess: () => send({ _tag: 'LineHeightBy', step: -1 }),
        onMore: () => send({ _tag: 'LineHeightBy', step: 1 }),
        canLess: canShrink(reading.lineHeight, LINE_HEIGHT),
        canMore: canGrow(reading.lineHeight, LINE_HEIGHT),
      })}
      {choiceView<ReadingWidth>({
        label: 'Width',
        options: [
          { value: 'narrow', label: 'Narrow' },
          { value: 'medium', label: 'Medium' },
          { value: 'wide', label: 'Wide' },
        ],
        value: reading.width,
        onChoose: (width) => send({ _tag: 'SetWidth', width }),
      })}
      {/* Each mode has its own position: the one of the mode on screen */}
      {positionView({
        label: focused ? 'Position (focus)' : 'Position',
        position: focused ? reading.focusPosition : reading.position,
        onChange: (position) =>
          send({
            _tag: 'SetPosition',
            position,
            focus: focused,
          }),
      })}
      {choiceView<ReadingFont>({
        label: 'Font',
        // Each named by its font, and drawn in it
        options: READING_FONTS.map((font) => ({
          value: font,
          label: READING_FONT_NAME[font],
          family: readingFontFamily(font),
        })),
        value: reading.font,
        onChoose: (font) => send({ _tag: 'SetFont', font }),
      })}
      {choiceView<'flow' | 'lines'>({
        label: 'Sentences',
        options: [
          { value: 'flow', label: 'Flowing' },
          { value: 'lines', label: 'One per line' },
        ],
        value: reading.sentenceLines ? 'lines' : 'flow',
        onChoose: (value) =>
          send({ _tag: 'SetSentenceLines', on: value === 'lines' }),
      })}
      <button
        type='button'
        onClick={() => send({ _tag: 'Reset' })}
        className={clsx(BUTTON, 'self-center')}
      >
        Reset
      </button>
    </div>
  )
}

// The reading settings, as a memo component: they show in a floating panel
// over the article, and change only with the settings themselves
export interface ReadingSettingsProps {
  reading: Reading
  focused: boolean
  pages: boolean
  dispatch: Dispatcher<ReadingMsg>
}

export const ReadingSettingsPropsEq: EqClass.Eq<ReadingSettingsProps> =
  EqClass.struct<ReadingSettingsProps>({
    reading: ReadingEq,
    focused: B.Eq,
    pages: B.Eq,
    dispatch: EqAlways,
  })

const ReadingSettingsView = ({
  reading,
  focused,
  pages,
  dispatch,
}: ReadingSettingsProps) =>
  readingView({ reading, focused, pages, send: dispatch })

export const ReadingSettingsMemo = memo(
  ReadingSettingsView,
  ReadingSettingsPropsEq.equals,
)

// Whether the system is in dark mode, for the tiles of a theme in auto
export const systemIsDark = (): boolean =>
  window.matchMedia('(prefers-color-scheme: dark)').matches

// The color theme of the page: a tile for each theme, in its own colors
// for the scheme on screen and the shade of text the switch picks, the
// scheme (auto follows the system) and the darker text; in an app with a
// table of contents, the chapters missing from it (`contents`)
export const themeView = ({
  theme: current,
  send,
  readerHint = 'The reader has its own, in the Aa of its header.',
  systemDark = systemIsDark(),
  contents = false,
}: {
  theme: ThemeModel
  send: Dispatcher<ThemeMsg>
  // What keeps its own size apart from the app, told under the font size
  readerHint?: string
  systemDark?: boolean
  // Whether the app shows the contents of a book, the ebook reader
  contents?: boolean
}) => {
  return (
    <div className='flex flex-col gap-3'>
      <div
        role='radiogroup'
        aria-label='Theme'
        className='grid grid-cols-3 gap-2'
      >
        {THEMES.map((theme) => {
          const palette = paletteOf(
            {
              theme: theme.id,
              scheme: current.scheme,
              darkerText: current.darkerText,
            },
            systemDark,
          )
          const picked = theme.id === current.theme
          return (
            <button
              key={theme.id}
              type='button'
              role='radio'
              aria-checked={picked}
              onClick={() => send({ _tag: 'SetTheme', theme: theme.id })}
              style={{
                backgroundColor: palette.bg,
                color: palette['text-main'],
                borderColor: picked ? palette.accent : palette.line,
              }}
              className={clsx(
                'flex flex-col items-center gap-1 rounded-xl py-3',
                picked ? 'border-2' : 'border',
              )}
            >
              <span className='text-xl font-semibold'>Aa</span>
              <span
                className='text-xs'
                style={{ color: palette['text-muted'] }}
              >
                {theme.name}
              </span>
            </button>
          )
        })}
      </div>
      {choiceView<ColorScheme>({
        label: 'Appearance',
        options: [
          { value: 'auto', label: 'Auto' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ],
        value: current.scheme,
        onChoose: (scheme) => send({ _tag: 'SetScheme', scheme }),
      })}
      {switchView({
        label: 'Darker text',
        on: current.darkerText,
        onChange: (on) => send({ _tag: 'SetDarkerText', on }),
      })}
      <p className='text-theme-text-muted text-xs'>
        Draws the main text of every theme near black, or near white in the
        dark.
      </p>
      {contents && (
        <>
          {switchView({
            label: ADD_MISSING_CHAPTERS,
            on: current.addMissingChapters,
            onChange: (on) => send({ _tag: 'SetAddMissingChapters', on }),
            tooltip: {
              id: 'customize:add-missing-chapters',
              content: tip(
                ADD_MISSING_CHAPTERS,
                'An entry for each chapter a book leaves out of its contents',
              ),
            },
          })}
          <p className='text-theme-text-muted text-xs'>
            Gives each chapter a book leaves out of its contents an entry of its
            own, named from its first line. Off, the contents are the entries of
            the book alone.
          </p>
        </>
      )}
      {/* A phone measures the app from the text size of the system
          (`reader.css`), so it shows no font size of its own */}
      <div className='contents max-md:hidden'>
        {stepperView({
          label: 'Font size',
          value: `${current.fontSize}px`,
          onLess: () =>
            send({ _tag: 'SetFontSize', size: current.fontSize - 1 }),
          onMore: () =>
            send({ _tag: 'SetFontSize', size: current.fontSize + 1 }),
          canLess: current.fontSize > FONT_SIZE_PX.min,
          canMore: current.fontSize < FONT_SIZE_PX.max,
        })}
        <p className='text-theme-text-muted text-xs'>
          The size of the text of the app, which the rest of it follows.{' '}
          {readerHint}
        </p>
      </div>
      <p className='text-theme-text-muted text-xs md:hidden'>
        On an iPhone the text of the app follows the text size of the system.{' '}
        {readerHint}
      </p>
      <button
        type='button'
        onClick={() => send({ _tag: 'Reset' })}
        disabled={
          current.theme === DEFAULT_THEME.theme &&
          current.scheme === DEFAULT_THEME.scheme &&
          current.fontSize === DEFAULT_THEME.fontSize &&
          current.darkerText === DEFAULT_THEME.darkerText &&
          current.addMissingChapters === DEFAULT_THEME.addMissingChapters
        }
        className={clsx(BUTTON, 'self-center')}
      >
        Reset
      </button>
    </div>
  )
}

// The Customize tab, as a memo component
export interface ThemeSettingsProps {
  theme: ThemeModel
  readerHint: string
  // Read when the props are worked out (`systemIsDark`): no message follows
  // the system scheme, so the next message of any kind shows a change
  systemDark: boolean
  // Whether the app shows the contents of a book (`themeView`)
  contents: boolean
  dispatch: Dispatcher<ThemeMsg>
}

export const ThemeSettingsPropsEq: EqClass.Eq<ThemeSettingsProps> =
  EqClass.struct<ThemeSettingsProps>({
    theme: ThemeModelEq,
    readerHint: S.Eq,
    systemDark: B.Eq,
    contents: B.Eq,
    dispatch: EqAlways,
  })

const ThemeSettingsView = ({
  theme,
  readerHint,
  systemDark,
  contents,
  dispatch,
}: ThemeSettingsProps) =>
  themeView({ theme, readerHint, systemDark, contents, send: dispatch })

export const ThemeSettingsMemo = memo(
  ThemeSettingsView,
  ThemeSettingsPropsEq.equals,
)

// A part of a tab of the settings, under its own heading; a line between
// the parts keeps them from blending together (`divide-y` of the tab)
export const settingsSectionView = ({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) => (
  <section className='-mx-5 flex flex-col gap-2 px-5 py-5 first:pt-0 last:pb-0'>
    <h3 className='text-sm font-semibold'>{title}</h3>
    {children}
  </section>
)

// A line of the About section: what, then which release or format
export const aboutRowView = (label: string, value: React.ReactNode) => (
  <p className='text-xs'>
    <span className='text-theme-text-muted'>{label}:</span> {value}
  </p>
)

// The release of an app, stamped on its build
export interface AppRelease {
  version: string
  commit: string | null
  builtAt: string
}

// The About section: which releases run, and the formats of the data the
// app keeps and of the box the Worker keeps for it
export const aboutView = ({
  app,
  appFormat,
  worker,
  workerFormat,
}: {
  app: AppRelease
  appFormat: number
  worker: WorkerVersion
  workerFormat: number
}) => (
  <div className='flex flex-col gap-1.5'>
    {aboutRowView(
      'App version',
      `${versionText(app.version, app.commit)}, built ${new Date(app.builtAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`,
    )}
    {aboutRowView('App data format', formatText(appFormat))}
    {aboutRowView('Worker version', workerVersionText(worker))}
    {aboutRowView('Worker data format', formatText(workerFormat))}
  </div>
)

// The settings dialog of an app: its tabs, and what the open one holds, at
// one height for every tab, so the dialog keeps its size when the tab
// changes
export const settingsDialogShellView = <T extends string>({
  tabs,
  current,
  onTab,
  onClose,
  content,
  surface = 'Dialog',
}: {
  tabs: { tab: T; label: string }[]
  current: T
  onTab: (tab: T) => void
  onClose: () => void
  content: React.ReactNode
  // A dialog, or a sheet from the bottom of a phone
  surface?: Surface
}) =>
  dialogOnView(surface, {
    title: 'Settings',
    wide: true,
    closeButton: true,
    onClose,
    children: (
      <div className='flex flex-col gap-4'>
        <div
          role='tablist'
          aria-label='Settings'
          className='bg-theme-panel flex gap-1 rounded-lg p-1'
        >
          {tabs.map((each) => (
            <button
              key={each.tab}
              type='button'
              role='tab'
              aria-selected={each.tab === current}
              onClick={() => onTab(each.tab)}
              // The same weight chosen or not, and on one line: a bolder
              // label grew wider and wrapped, and the tab grew taller
              className={clsx(
                'flex-1 rounded-md px-2 py-1.5 text-xs whitespace-nowrap',
                each.tab === current
                  ? 'bg-theme-accent text-theme-bg'
                  : 'hover:bg-theme-hover',
              )}
            >
              {each.label}
            </button>
          ))}
        </div>
        <div
          role='tabpanel'
          aria-label={current}
          // As wide as the dialog, so the line under the tabs and the lines
          // between the parts of a tab run from edge to edge
          className={clsx(
            'border-theme-line -mx-5 -mb-5 h-[min(46rem,78dvh)] border-t px-5 py-5',
            SCROLLBAR_SMALL,
          )}
        >
          {content}
        </div>
      </div>
    ),
  })
