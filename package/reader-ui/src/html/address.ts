/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// Which addresses are of the device or its network. A feed is written by
// strangers: a page served from a public host that fetched a feed, or
// showed an image, at such an address would reach the device or the home
// network of the reader (Chrome then asks to "access other apps and
// services on this device"). The page and the feed proxy (the Worker) both
// refuse them, with these rules, the address spaces Chrome itself treats
// as local. A name is judged by its spelling only: a public name that
// resolves to a private address is not caught here

// `URL` spells every IPv4 address (`127.1`, `0x7f000001`) as four numbers,
// so only such a host is held against these ranges: `0.gravatar.com` is a
// public name
const IPV4 = /^\d+\.\d+\.\d+\.\d+$/

const PRIVATE_IPV4 = [
  /^0\./,
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
]

const PRIVATE_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.home.arpa',
  '.lan',
  '.localdomain',
  '.home',
  '.corp',
]

// The IPv6 loopback and unspecified addresses aside, the private ranges as
// `URL` spells them (in lower case, without leading zeros): unique local
// (`fc00::/7`), link local and the old site local (`fe80::/9`), and the
// documentation ranges (`2001:db8::/32`, `3fff::/20`), which Chrome counts
// as local too
const PRIVATE_IPV6 = [
  /^f[cd][0-9a-f]{2}:/,
  /^fe[89a-f][0-9a-f]:/,
  /^2001:db8:/,
  /^3fff:([0-9a-f]{1,3})?:/,
]

// An IPv4 address written as IPv6 (`::ffff:127.0.0.1`), which `URL` spells
// in hex (`::ffff:7f00:1`), as the IPv4 address
const mappedIpv4 = (host: string): string | null => {
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host)
  if (match?.[1] === undefined || match[2] === undefined) {
    return null
  }
  const high = parseInt(match[1], 16)
  const low = parseInt(match[2], 16)
  return [high >> 8, high & 255, low >> 8, low & 255].join('.')
}

// Whether a host name (as `URL` gives it, IPv6 with or without its
// brackets) is the device or a private network: `localhost`, a name of one
// label (`nas`, which only a local network resolves), the names that never
// leave a home or company network, the private, loopback, link local and
// shared IPv4 ranges, and the IPv6 ranges above
export const isPrivateHost = (hostname: string): boolean => {
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.+$/, '')
  if (host.includes(':')) {
    const ipv4 = mappedIpv4(host)
    return (
      host === '::1' ||
      host === '::' ||
      (ipv4 !== null && isPrivateHost(ipv4)) ||
      PRIVATE_IPV6.some((range) => range.test(host))
    )
  }
  if (IPV4.test(host)) {
    return PRIVATE_IPV4.some((range) => range.test(host))
  }
  return (
    !host.includes('.') ||
    PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))
  )
}

// Whether an http or https address points at a private host. Other
// schemes (a `blob:` image, a `mailto:` link) are left to the caller
export const isPrivateUrl = (url: URL): boolean =>
  (url.protocol === 'http:' || url.protocol === 'https:') &&
  isPrivateHost(url.hostname)

// Whether the page itself runs on the device or its network (the dev
// server, an app window), where reaching local addresses is what the
// reader asked for. Only a page served over http or https from a public
// host refuses them
export const servedLocally = (
  location:
    Pick<Location, 'protocol' | 'hostname'> | undefined = globalThis.location,
): boolean =>
  location === undefined ||
  (location.protocol !== 'http:' && location.protocol !== 'https:') ||
  isPrivateHost(location.hostname)
