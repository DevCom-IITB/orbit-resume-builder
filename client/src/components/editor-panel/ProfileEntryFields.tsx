import { useState, type FormEvent, type HTMLInputTypeAttribute } from 'react'

type Fields = Record<string, unknown>
export type ProfileSection = 'header' | 'education'

type FieldDefinition = {
    key: string
    label: string
    required?: boolean
    type?: HTMLInputTypeAttribute
}

const headerFields: FieldDefinition[] = [
    { key: 'name', label: 'Full name', required: true },
    { key: 'roll_no', label: 'Roll number' },
    { key: 'degree', label: 'Degree' },
    { key: 'department', label: 'Department' },
    { key: 'institution', label: 'Institution' },
    { key: 'email', label: 'Email', type: 'email' },
    { key: 'phone', label: 'Phone number', type: 'tel' },
    { key: 'gender', label: 'Gender' },
]

const educationFields: FieldDefinition[] = [
    { key: 'examination', label: 'Examination', required: true },
    { key: 'university', label: 'University or board' },
    { key: 'institute', label: 'Institute or school', required: true },
    { key: 'year', label: 'Year of completion' },
    { key: 'cpi', label: 'CPI or score' },
    { key: 'note', label: 'Note (optional)' },
]

const examinations = ['Graduation', 'Intermediate', 'Matriculation', 'Other']

function asFields(value: unknown): Fields {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Fields)
        : {}
}

export default function ProfileEntryFields({
    section,
    content,
    defaults,
    onSave,
}: {
    section: ProfileSection
    content: unknown
    defaults?: unknown
    onSave: (content: Fields | Fields[]) => Promise<void>
}) {
    const getRows = (): Fields[] => {
        if (section === 'header')
            return [{ ...asFields(defaults), ...asFields(content) }]
        const savedRows = Array.isArray(content)
            ? content
            : content
              ? [content]
              : []
        const initialRows = savedRows.length
            ? savedRows
            : Array.isArray(defaults) && defaults.length
              ? defaults
              : [{}]
        return initialRows.map(asFields)
    }
    const [lastContent, setLastContent] = useState(content)
    const [rows, setRows] = useState(getRows)
    if (lastContent !== content) {
        setLastContent(content)
        setRows(getRows())
    }
    const [saving, setSaving] = useState(false)
    const [message, setMessage] = useState('')
    const fields = section === 'header' ? headerFields : educationFields

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        setSaving(true)
        setMessage('')
        try {
            await onSave(section === 'header' ? rows[0] : rows)
            setMessage('Saved')
        } catch {
            setMessage('Could not save. Please try again.')
        } finally {
            setSaving(false)
        }
    }

    return (
        <form
            className="section-item-inner-card profile-entry-form"
            onSubmit={save}
        >
            <fieldset disabled={saving}>
                {rows.map((row, index) => (
                    <fieldset key={index} className="profile-entry-grid">
                        {rows.length > 1 && (
                            <legend>Education row {index + 1}</legend>
                        )}
                        {fields.map(({ key, label, required, type }) => {
                            const value =
                                typeof row[key] === 'string' ||
                                typeof row[key] === 'number'
                                    ? String(row[key])
                                    : ''
                            const changeValue = (next: string) => {
                                setRows((current) =>
                                    current.map((item, i) =>
                                        i === index
                                            ? { ...item, [key]: next }
                                            : item
                                    )
                                )
                                setMessage('')
                            }
                            return (
                                <label key={key}>
                                    {label}
                                    {key === 'examination' ? (
                                        <select
                                            required={required}
                                            value={value}
                                            onChange={(event) =>
                                                changeValue(event.target.value)
                                            }
                                        >
                                            <option value="">
                                                Select examination
                                            </option>
                                            {value &&
                                                !examinations.includes(
                                                    value
                                                ) && (
                                                    <option value={value}>
                                                        {value}
                                                    </option>
                                                )}
                                            {examinations.map((exam) => (
                                                <option key={exam}>
                                                    {exam}
                                                </option>
                                            ))}
                                        </select>
                                    ) : (
                                        <input
                                            required={required}
                                            type={type ?? 'text'}
                                            value={value}
                                            onChange={(event) =>
                                                changeValue(event.target.value)
                                            }
                                        />
                                    )}
                                </label>
                            )
                        })}
                    </fieldset>
                ))}
                <button
                    type="submit"
                    className="item-reorder-toggle-button edit"
                >
                    {saving ? 'Saving…' : 'Save'}
                </button>
                {message && <span role="status">{message}</span>}
            </fieldset>
        </form>
    )
}
