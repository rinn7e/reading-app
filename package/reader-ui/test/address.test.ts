/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { describe, expect, it } from 'vitest'

import { isPrivateHost, isPrivateUrl, servedLocally } from '../src/html/address'

const hostOf = (address: string): string => new URL(address).hostname

describe('telling the addresses of the device and its network', () => {
  it('finds the names that never leave the device or its network', () => {
    for (const host of [
      'localhost',
      'LocalHost',
      'localhost.',
      'app.localhost',
      'printer.local',
      'nas.internal',
      'router.home.arpa',
      'printer.lan',
      'localhost.localdomain',
      'nas.home',
      'files.corp',
      'nas',
      'router.',
    ]) {
      expect(isPrivateHost(host), host).toBe(true)
    }
  })

  it('finds each private, loopback, link local and shared IPv4 range', () => {
    for (const host of [
      '0.0.0.0',
      '10.0.0.5',
      '127.0.0.1',
      '127.255.255.254',
      '169.254.169.254',
      '172.16.0.1',
      '172.31.255.255',
      '192.168.1.1',
      '100.64.0.1',
      '100.127.255.255',
    ]) {
      expect(isPrivateHost(host), host).toBe(true)
    }
  })

  it('finds IPv6 loopback, unique local and link local, in brackets too', () => {
    for (const address of [
      'http://[::1]/',
      'http://[::]/',
      'http://[fc00::1]/',
      'http://[fd12:3456::1]/',
      'http://[fe80::1]/',
      'http://[febf::1]/',
      'http://[fec0::1]/',
      'http://[feff::1]/',
      'http://[2001:db8::1]/',
      'http://[3fff::1]/',
      'http://[3fff:fff::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:192.168.0.1]/',
    ]) {
      expect(isPrivateHost(hostOf(address)), address).toBe(true)
    }
    expect(isPrivateHost('[::1]')).toBe(true)
    expect(isPrivateHost('::1')).toBe(true)
  })

  it('finds IPv4 addresses however they are spelled', () => {
    for (const address of [
      'http://2130706433/',
      'http://0x7f.1/',
      'http://127.1/',
      'http://0300.0250.1.1/',
    ]) {
      expect(isPrivateHost(hostOf(address)), address).toBe(true)
    }
  })

  it('leaves public addresses alone', () => {
    for (const host of [
      'example.com',
      'reader.rinn7e.com',
      'localhost.example.com',
      'local.example',
      '0.gravatar.com',
      '10.com',
      '192.168.example.org',
      '127.0.0.1.nip.io',
      '8.8.8.8',
      '172.32.0.1',
      '172.15.0.1',
      '100.128.0.1',
      '192.169.0.1',
      '[2001:4860::8888]',
      '[2001:db9::1]',
      '[3fff:1000::1]',
      '[::ffff:8.8.8.8]',
      '[fc::1]',
    ]) {
      expect(isPrivateHost(host), host).toBe(false)
    }
  })

  it('judges only http and https addresses', () => {
    expect(isPrivateUrl(new URL('http://localhost:5310/feed'))).toBe(true)
    expect(isPrivateUrl(new URL('https://example.com/feed'))).toBe(false)
    expect(isPrivateUrl(new URL('blob:http://localhost/1234'))).toBe(false)
    expect(isPrivateUrl(new URL('mailto:a@localhost'))).toBe(false)
  })

  it('knows a page served locally from a published one', () => {
    expect(servedLocally({ protocol: 'http:', hostname: 'localhost' })).toBe(
      true,
    )
    expect(servedLocally({ protocol: 'http:', hostname: '192.168.1.4' })).toBe(
      true,
    )
    expect(servedLocally({ protocol: 'file:', hostname: '' })).toBe(true)
    expect(
      servedLocally({ protocol: 'https:', hostname: 'reader.rinn7e.com' }),
    ).toBe(false)
  })
})
