/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { Program } from 'react-tea-cup'
import { Cmd, Sub } from 'tea-cup-fp'

// The reader: one TEA program for the whole page
export const AppProgram = () => (
  <Program<null, never>
    init={() => [null, Cmd.none()]}
    update={(_msg, model) => [model, Cmd.none()]}
    view={() => <main className='p-6'>RSS Reader</main>}
    subscriptions={() => Sub.none()}
  />
)
