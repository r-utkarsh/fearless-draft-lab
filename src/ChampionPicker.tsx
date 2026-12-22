import { useEffect, useId, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

interface ChampionPickerProps {
  label: string
  champions: string[]
  value: string
  required?: boolean
  error?: string
  onChange: (value: string) => void
}

function searchKey(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function ChampionPicker({ label, champions, value, required = true, error, onChange }: ChampionPickerProps) {
  const id = useId()
  const listId = id + '-list'
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const [query, setQuery] = useState<string>()
  const [active, setActive] = useState(-1)
  const [above, setAbove] = useState(false)
  const open = query !== undefined
  const key = searchKey(query ?? '')
  const matching = champions.filter((name) => searchKey(name).includes(key))
  const options = key
    ? [...matching.filter((name) => searchKey(name).startsWith(key)), ...matching.filter((name) => !searchKey(name).startsWith(key))]
    : matching

  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  function show(input: HTMLInputElement, search: string) {
    const rect = input.getBoundingClientRect()
    const viewportBottom = window.visualViewport
      ? window.visualViewport.height + window.visualViewport.offsetTop
      : window.innerHeight
    setAbove(viewportBottom - rect.bottom < 244 && rect.top > viewportBottom - rect.bottom)
    setQuery(search)
    setActive(-1)
  }

  function close() {
    setQuery(undefined)
    setActive(-1)
  }

  function choose(name: string) {
    onChange(name)
    close()
  }

  function navigate(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) show(event.currentTarget, '')
      const last = (open ? options.length : champions.length) - 1
      if (last < 0) return
      if (event.key === 'ArrowDown') setActive(active >= last ? 0 : active + 1)
      else setActive(active <= 0 ? last : active - 1)
    } else if (open && event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (open && event.key === 'Enter') {
      event.preventDefault()
      const option = options[active] ?? options.find((name) => searchKey(name) === searchKey(value))
      if (option) choose(option)
      else close()
    }
  }

  return <div className="champion-picker">
    <label htmlFor={id}>{label}</label>
    <div className="champion-input" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}>
      <input
        ref={field}
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options[active] ? listId + '-' + active : undefined}
        autoComplete="off"
        spellCheck={false}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? id + '-error' : undefined}
        maxLength={100}
        value={value}
        placeholder="Search champions"
        onClick={(event) => { if (!open) show(event.currentTarget, '') }}
        onChange={(event) => {
          onChange(event.target.value)
          show(event.currentTarget, event.target.value)
        }}
        onKeyDown={navigate}
      />
      <button
        className="champion-toggle"
        type="button"
        aria-label={(open ? 'Close ' : 'Open ') + label.toLowerCase() + ' options'}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (open) close()
          else if (field.current) {
            field.current.focus({ preventScroll: true })
            show(field.current, '')
          }
        }}
      ><span className="champion-chevron" aria-hidden="true" /></button>
      {open && <div className={'champion-menu' + (above ? ' champion-menu-above' : '')}>
        <p className="champion-menu-caption" role="status">
          {options.length ? (key ? options.length + (options.length === 1 ? ' match' : ' matches') : 'Champion catalog') : 'No catalog matches'}
        </p>
        <ul id={listId} ref={list} role="listbox" aria-label={label + ' suggestions'}>
          {options.map((name, index) => (
            <li
              key={name}
              id={listId + '-' + index}
              role="option"
              aria-selected={active === index}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(name)}
            >{name}</li>
          ))}
        </ul>
        {!options.length && <p className="champion-menu-empty">Try a different spelling. You can also enter a champion alias.</p>}
      </div>}
    </div>
    {error && <p className="manual-field-error" id={id + '-error'}>{error}</p>}
  </div>
}
