/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { Program } from 'react-tea-cup'

import { subscriptions } from './subscription'
import { type Model, type Msg } from './type'
import { initWrapper, updateWrapper } from './update'
import { appView } from './view'

// The reader: one TEA program for the whole page, its URL following the
// model (`withUrl`)
export const AppProgram = () => (
  <Program<Model, Msg>
    init={initWrapper}
    update={updateWrapper}
    view={(dispatch, model) => appView({ dispatch, model })}
    subscriptions={subscriptions}
  />
)
