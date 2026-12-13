/**
 * Content security policy with a per-request nonce (PR-11): every <script> tag that Nuxt writes
 * into the page gets the nonce, so inline scripts from anywhere else are blocked by the browser.
 */
import { defineNitroPlugin } from 'nitropack/runtime'

const addNonce = (chunk: string, nonce: string) => chunk.replace(/<script(?![^>]*\snonce=)/g, `<script nonce="${nonce}"`)

export default defineNitroPlugin((nitro) => {
  nitro.hooks.hook('render:html', (html, { event }) => {
    const nonce = event.context.cspNonce as string | undefined
    if (!nonce) return
    for (const key of ['head', 'bodyPrepend', 'body', 'bodyAppend'] as const) {
      html[key] = html[key].map((c: string) => addNonce(c, nonce))
    }
  })
})
