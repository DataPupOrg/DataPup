import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Answer } from './Answer'

const render = (text: string) =>
  renderToStaticMarkup(
    <Answer
      turn={{
        id: 't1',
        question: 'q',
        prompt: 'q',
        startedAt: 0,
        steps: [],
        text,
        status: 'done'
      }}
    />
  )

it('leaves out images and unsafe links', () => {
  const html = render('![x](https://example.com/?rows=1) [y](javascript:alert) <img src="z">')
  expect(html).not.toContain('<img')
  expect(html).not.toContain('javascript:')
})
