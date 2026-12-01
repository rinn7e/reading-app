/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The stand-in of the Google Picker that `script/fake-google.ts` serves as
// `/js/api.js`: `gapi.load` and the parts of `google.picker` the page of the
// Picker of the app calls (`picker_page` in `src-tauri/src/drive.rs`). It
// lists the EPUB files of the whole fake Drive, as the Picker does with the
// session of the user, and a pick gives the app those files (`/fake/pick`),
// as Google does under `drive.file`

const base = new URL('..', document.currentScript.src).href

window.gapi = { load: (_name, done) => done() }

class DocsView {
  setMimeTypes() {
    return this
  }
  setIncludeFolders() {
    return this
  }
  setSelectFolderEnabled() {
    return this
  }
}

class PickerBuilder {
  addView() {
    return this
  }
  enableFeature() {
    return this
  }
  setOAuthToken(token) {
    this.token = token
    return this
  }
  setDeveloperKey() {
    return this
  }
  setAppId() {
    return this
  }
  setTitle() {
    return this
  }
  setCallback(callback) {
    this.callback = callback
    return this
  }
  build() {
    return this
  }
  async setVisible() {
    const list = await (await fetch(`${base}fake/picker-files`)).json()
    const form = document.createElement('form')
    const title = document.createElement('h2')
    title.textContent = 'Fake Google Picker'
    form.append(title)
    for (const file of list.files) {
      const label = document.createElement('label')
      label.style.display = 'block'
      const box = document.createElement('input')
      box.type = 'checkbox'
      box.name = 'id'
      box.value = file.id
      label.append(box, ` ${file.name}`)
      form.append(label)
    }
    const select = document.createElement('button')
    select.textContent = 'Select'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = 'Cancel'
    form.append(select, ' ', cancel)
    document.body.append(form)
    const finish = async (ids) => {
      await fetch(`${base}fake/pick`, {
        method: 'POST',
        body: JSON.stringify({ ids, token: this.token }),
      })
      form.remove()
      this.callback(
        ids.length === 0
          ? { action: 'cancel' }
          : { action: 'picked', docs: ids.map((id) => ({ id })) },
      )
    }
    form.onsubmit = (event) => {
      event.preventDefault()
      void finish(new FormData(form).getAll('id'))
    }
    cancel.onclick = () => void finish([])
  }
}

window.google = {
  picker: {
    DocsView,
    PickerBuilder,
    ViewId: { DOCS: 'docs' },
    Feature: { MULTISELECT_ENABLED: 'multi' },
    Action: { PICKED: 'picked', CANCEL: 'cancel' },
  },
}
