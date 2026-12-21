<script lang="ts">
  import { tick } from 'svelte'
  import IconAdd from '~icons/material-symbols/add'
  import IconClose from '~icons/material-symbols/close'
  import {
    addCodeDef,
    codeKeysLabel,
    codeName,
    codesNeeded,
    MAX_CODES,
    type CodeDef,
  } from '$lib/codes/codes'
  import { heldCodes } from '$lib/stores/codeRecorder'
  import { drawingConfig } from '$lib/stores/drawingConfig'
  import { drawingState } from '$lib/stores/drawingState'

  let list: HTMLUListElement
  let addButton = $state<HTMLButtonElement>()

  const defs = $derived($drawingConfig.codeDefs)
  const lastSlot = $derived(defs.length - 1)
  // Paths refer to codes by position, so only the last can go, and only while unused.
  const lastInUse = $derived(
    codesNeeded($drawingState.paths) >= defs.length || $heldCodes.has(lastSlot)
  )

  function setCodeDef(slot: number, patch: Partial<CodeDef>) {
    drawingConfig.update((c) => ({
      ...c,
      codeDefs: c.codeDefs.map((def, i) => (i === slot ? { ...def, ...patch } : def)),
    }))
  }

  async function addCode() {
    drawingConfig.update((c) => ({ ...c, codeDefs: addCodeDef(c.codeDefs) }))
    await tick()
    list.querySelector<HTMLInputElement>('li:last-child input[type="text"]')?.select()
  }

  async function removeLastCode() {
    drawingConfig.update((c) => ({ ...c, codeDefs: c.codeDefs.slice(0, -1) }))
    await tick()
    addButton?.focus()
  }
</script>

<div class="flex flex-col gap-4 px-3 py-4">
  <p class="text-xs text-base-content/60">
    Hold {codeKeysLabel(defs.length)} while recording to code that stretch of the current path.
    {#if defs.length > 1}Hold several at once to overlap codes.{/if}
    Each path exports with its own code file.
  </p>
  <div class="flex flex-col gap-1">
    <ul bind:this={list} class="flex flex-col gap-1" aria-label="Codes">
      {#each defs as def, slot (slot)}
        {@const isHeld = $heldCodes.has(slot)}
        <li
          class="flex items-center gap-2 rounded px-2 py-1 transition-colors"
          class:bg-base-200={isHeld}
        >
          <kbd class="kbd kbd-sm w-7 shrink-0" class:kbd-held={isHeld}>{slot + 1}</kbd>
          <input
            type="color"
            class="w-7 h-7 shrink-0 cursor-pointer rounded border-0 bg-transparent p-0"
            value={def.color}
            aria-label="Color for code {slot + 1}"
            oninput={(e) => setCodeDef(slot, { color: e.currentTarget.value })}
          />
          <input
            type="text"
            class="input input-bordered input-sm w-full"
            value={def.name}
            placeholder="Code {slot + 1}"
            aria-label="Name for code {slot + 1}"
            onchange={(e) => setCodeDef(slot, { name: e.currentTarget.value })}
            onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          <span class="flex w-4 shrink-0">
            {#if slot === lastSlot && slot > 0}
              <button
                class="text-base-content/40 enabled:hover:text-error enabled:cursor-pointer disabled:opacity-40"
                onclick={removeLastCode}
                disabled={lastInUse}
                title={lastInUse ? 'In use, so it can’t be removed' : 'Remove code'}
                aria-label="Remove {codeName(defs, slot)}"
              >
                <IconClose class="w-4 h-4" />
              </button>
            {/if}
          </span>
        </li>
      {/each}
    </ul>
    {#if defs.length < MAX_CODES}
      <button
        bind:this={addButton}
        class="flex items-center gap-2 rounded px-2 py-1 text-sm text-base-content/60 cursor-pointer hover:bg-base-200 hover:text-base-content"
        onclick={addCode}
      >
        <kbd class="kbd kbd-sm w-7 shrink-0 opacity-60">{defs.length + 1}</kbd>
        <span class="flex w-7 shrink-0 justify-center"><IconAdd class="w-4 h-4" /></span>
        Add code
      </button>
    {/if}
  </div>
</div>

<style>
  .kbd-held {
    background-color: var(--color-primary);
    color: var(--color-primary-content);
  }
</style>
