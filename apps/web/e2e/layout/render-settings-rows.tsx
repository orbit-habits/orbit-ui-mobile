import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CheckRow } from '../../components/ui/check-row'
import { ListRow } from '../../components/ui/list-row'
import { BarChart3, Mail } from '../../components/ui/icons'

interface RowsInput {
  labels: string[]
  habitName?: string
  checkRows?: { description: string; value: string; placement: 'inset' | 'column' }
  listRows?: { description: string; value: string; placement: 'inset' | 'column' }
}

function checkRowElements({ labels, checkRows }: Required<Pick<RowsInput, 'checkRows'>> & Pick<RowsInput, 'labels'>) {
  return labels.map((label, index) => createElement(CheckRow, { key: label, label, description: checkRows.description, value: checkRows.value, placement: checkRows.placement, checked: index % 2 === 0, onChange: () => {} }))
}

function listRowFitElements({ labels, listRows }: Required<Pick<RowsInput, 'listRows'>> & Pick<RowsInput, 'labels'>) {
  return labels.map((title) => createElement(ListRow, { key: title, title, description: listRows.description, value: listRows.value, placement: listRows.placement === 'column' ? 'column' : undefined, chevron: false, textMode: 'label' }))
}

function listRowElements({ labels, habitName }: Pick<RowsInput, 'labels' | 'habitName'>) {
  if (habitName === undefined) {
    return [
      createElement(ListRow, { title: labels[0]!, chevron: false, textMode: 'label' }),
      createElement(ListRow, { title: labels[0]!, chevron: false, textMode: 'label' }),
    ]
  }
  return [
    createElement(ListRow, { title: labels[0]!, icon: createElement(BarChart3, { size: 24 }), chevron: false, textMode: 'label', toggle: { checked: true, onChange: () => {} } }),
    createElement(ListRow, { title: labels[1]!, icon: createElement(Mail, { size: 24 }), chevron: false, textMode: 'label', toggle: { checked: true, onChange: () => {} } }),
    createElement(ListRow, { title: labels[2]!, chevron: false, textMode: 'label', onClick: () => {} }),
    createElement(ListRow, { title: labels[3]!, chevron: false, textMode: 'label' }),
    createElement(ListRow, { title: habitName, textMode: 'personal', chevron: false }),
  ]
}

const { labels, habitName, checkRows, listRows } = JSON.parse(readFileSync(0, 'utf8')) as RowsInput

const rows = listRows ? listRowFitElements({ labels, listRows }) : checkRows ? checkRowElements({ labels, checkRows }) : listRowElements({ labels, habitName })

process.stdout.write(renderToStaticMarkup(createElement('main', null, ...rows)))
