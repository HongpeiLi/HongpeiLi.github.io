---
title: Research
type: landing
cms_exclude: true
# Papers are listed here only; they get no page of their own.
# Their files (cite.bib) are still published for the Cite links.
cascade:
  - _target:
      kind: page
    build:
      render: never
      list: always
      publishResources: true
    sidebar:
      hidden: true

sections:
  - block: publication-archive
    id: papers
    content:
      title: Research
      description: Work on large-scale optimization, GPU-accelerated algorithms, and machine learning.
    design:
      css_class: papers-archive
      spacing:
        padding: ['0', '0', '0', '0']
---
