/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { APP_NAME, LOGO_VARIANT } from './app'

// The logo of the ebook reader, in the middle of the top bar
export const logoView = () => (
  <img
    src={`${import.meta.env.BASE_URL}logo/${LOGO_VARIANT}.svg`}
    alt={APP_NAME}
    title={APP_NAME}
    width={24}
    height={24}
    className='h-6 w-6 select-none'
    draggable={false}
  />
)
