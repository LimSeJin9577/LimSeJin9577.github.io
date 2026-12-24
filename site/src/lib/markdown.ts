/**
 * MDX 본문을 평범한 마크다운으로 바꾼다. 에이전트가 읽는 /posts/<slug>.md 와 llms-full.txt 에 쓴다.
 * 정규식 대신 MDX를 파싱해서 바꾸므로 코드 블록 안의 태그는 건드리지 않는다.
 */
import type { BlockContent, Paragraph, Root, RootContent } from 'mdast';
import type { MdxJsxAttribute, MdxJsxExpressionAttribute } from 'mdast-util-mdx-jsx';
import remarkGfm from 'remark-gfm';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import remarkStringify from 'remark-stringify';
import { unified } from 'unified';
import { site } from './site.ts';

const attr = (attributes: (MdxJsxAttribute | MdxJsxExpressionAttribute)[], name: string): string => {
  const found = attributes.find((a) => a.type === 'mdxJsxAttribute' && a.name === name);
  return typeof found?.value === 'string' ? found.value : '';
};

const paragraph = (value: string, type: 'strong' | 'text' = 'text'): Paragraph => ({
  type: 'paragraph',
  children: [type === 'strong' ? { type, children: [{ type: 'text', value }] } : { type, value }],
});

function transform(nodes: RootContent[]): RootContent[] {
  return nodes.flatMap((node): RootContent[] => {
    switch (node.type) {
      case 'mdxjsEsm':
      case 'mdxFlowExpression':
      case 'mdxTextExpression':
        return [];
      case 'mdxJsxFlowElement':
      case 'mdxJsxTextElement': {
        const children = transform(node.children as RootContent[]);
        const get = (name: string) => attr(node.attributes, name);
        const caption = get('caption');
        const note = caption ? [paragraph(`그림: ${caption}`)] : [];
        switch (node.name) {
          case 'Step':
            return [paragraph(get('title'), 'strong'), ...children];
          case 'Callout':
            return [
              {
                type: 'blockquote',
                children: [
                  ...(get('title') ? [paragraph(get('title'), 'strong')] : []),
                  ...(children as BlockContent[]),
                ],
              },
            ];
          case 'Lab':
            return [paragraph(`랩: ${site.url}/labs/#${get('id')}`)];
          default:
            return [...note, ...children];
        }
      }
      default:
        if ('children' in node) {
          return [{ ...node, children: transform(node.children as RootContent[]) } as RootContent];
        }
        return [node];
    }
  });
}

const base = unified().use(remarkParse).use(remarkGfm);
const mdxParser = base().use(remarkMdx).freeze();
const mdParser = base().freeze();
const writer = unified()
  .use(remarkGfm)
  .use(remarkStringify, { bullet: '-', fences: true, rule: '-' })
  .freeze();

export function toPlainMarkdown(source: string, isMdx = true): string {
  const tree: Root = (isMdx ? mdxParser : mdParser).parse(source);
  return writer.stringify({ type: 'root', children: transform(tree.children) }).trim() + '\n';
}

