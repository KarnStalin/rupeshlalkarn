#!/usr/bin/env python3
"""Keep scientific terms and academic records in English during automatic translation.

Run after editing public HTML. Adds static Google/HTML translation exclusions without
rewriting text, links, whitespace, scripts, or the surrounding document formatting.
"""
from dataclasses import dataclass, field
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'}
SKIP = {'head', 'script', 'style', 'textarea', 'noscript', 'template', 'svg'}
RECORD_CLASSES = {'publication', 'paper-list', 'authors', 'journal-details', 'citation', 'citation-block', 'grant-abstract', 'rlk-brand', 'footer-name'}
RECORD_IDS = {'aepc-title', 'ugc-title', 'hybrid-title'}
TERMS = [
    'Physics-Guided Descriptor Modelling', 'Physics-Guided Descriptor Modeling',
    'MXenes', 'MXene', 'MAX phase', 'MAX', 'titanium carbonitride',
    'Ti₃CNTₓ', 'Ti₃C₂Tₓ', 'Ti3CNTx', 'Ti3C2Tx', 'Tₓ', 'Mn', 'Co',
    'titanium carbide', 'zinc oxide', 'copper oxide', 'nickel sulfide',
    'copper sulfide', 'zinc sulfide', 'molybdenum disulfide',
    'dimethyl sulfoxide', 'lithium fluoride', 'hydrochloric acid',
    'cobalt', 'manganese', 'titanium', 'germanium', 'tellurium',
    'aluminium', 'aluminum', 'nickel', 'copper', 'zinc', 'molybdenum',
    'hafnium', 'tin', 'sulfur', 'sulphur', 'fluorine', 'oxygen', 'nitrogen', 'carbon',
    'Cobalt-Substituted', 'Co-Substitution', 'Co-Doped', 'cobalt substitution',
    'Mn₁₋ₓCoₓGeTeO₆', 'Mn₁−ₓCoₓGeTeO₆', 'Mn1-xCoxGeTeO6',
    'X-ray photoelectron spectroscopy', 'X-ray diffraction', 'X ray diffraction',
    'Raman spectroscopy', 'Raman', 'Fourier-transform infrared spectroscopy',
    'Fourier transform infrared spectroscopy', 'Scanning electron microscopy',
    'Energy-dispersive X-ray spectroscopy', 'Energy dispersive X-ray spectroscopy',
    'Lorentz transmission electron microscopy', 'Transmission electron microscopy',
    'Cyclic voltammetry', 'Electrochemical impedance spectroscopy',
    'Galvanostatic charge–discharge', 'Galvanostatic charge-discharge',
    'Galvanostatic charge–discharge', 'Dynamic light scattering',
    'Zeta potential', 'Zeta-potential', 'Rietveld refinement',
    'Thermogravimetric analysis', 'Derivative thermogravimetry',
    'Kissinger–Akahira–Sunose', 'Flynn–Wall–Ozawa', 'Kissinger', 'Friedman', 'Starink',
    'Brunauer–Emmett–Teller', 'Density functional theory',
    'MATLAB', 'Simulink', 'SolidWorks', 'ANSYS', 'AutoCAD', 'ImageJ', 'OriginPro',
    'XRD', 'FTIR', 'XPS', 'SEM', 'EDS', 'EDX', 'TEM', 'LTEM', 'BET', 'DFT',
    'TGA', 'DTG', 'DLS', 'CV', 'EIS', 'GCD', 'PPMS', 'MPMS', 'VSM', 'SQUID',
    'FWO', 'KAS', 'DMSO', 'PDB', 'GCMS', 'GC-MS', 'FAME', 'BSFC', 'BTE',
    'NAST', 'PVAMU', 'AEPC', 'UGC', 'DOE', 'NSF', 'ORCID', 'DOI',
    'Plasto diesel blend', 'Plasto diesel blends', 'Jatropha curcas', 'Jatropha',
    'Google Scholar', 'LinkedIn',
    'Rupesh Lal Karn', 'Gururaj M. Neelgund', 'Raghava R. Kommalapati',
    'Raghava Kommalapati', 'Rambod Rayegan', 'Seena Reeves', 'Sunil Karna',
    'John Singleton', 'Charudatta Phatak', 'Laxman Palikhel', 'Rabindra Prashad Dhakal',
    'Barsha Neupane', 'Bikash Shrestha', 'Kushal Bhattarai',
    'Prairie View A&M University', 'Institute of Engineering', 'Tribhuvan University',
    'Thapathali Campus', 'Nepal Academy of Science and Technology',
    'Argonne National Laboratory', 'Los Alamos National Laboratory',
    'Alternative Energy Promotion Centre', 'University Grant Commission',
    'Kantipur City College', 'Purbanchal University', 'Everest Engineering College',
    'Pokhara University', 'Universal College', 'Nepal Red Cross Society',
]

def term_pattern(term):
    # Preserve the source entity spelling and existing line breaks inside phrases.
    return re.escape(term).replace(r'\ ', r'\s+').replace(r'\&', r'(?:&amp;|&)')

words = '|'.join(term_pattern(t) for t in sorted(set(TERMS), key=len, reverse=True))
CHEMICAL = r'(?:(?:Ti|Mn|Al|Ge|Te|Co|Ni|Cu|Zn|Mo|Hf|Sn|Li|Fe|Cr|Si|Ca|Mg|Na|Cl|C|N|O|S|H|F)(?:[0-9₀-₉ₓxy⁺⁻−₋–.+-]*)){2,}'
TECHNICAL = re.compile(r'(?<![\w])(?:'+words+r')(?![\w])', re.I)
CHEMICALS = re.compile(r'(?<![\w])'+CHEMICAL+r'(?<!\.)(?![\w])')
BLENDS = re.compile(r'(?<![\w])(?:JB|PDB|B)[0-9]+(?![\w])')
PEOPLE = re.compile(r'\b(?:Dr\.|Prof\.|Er\.)\s+[A-Z][a-z]+(?:\s+(?:[A-Z]\.|[A-Z][a-z]+)){1,4}')

@dataclass
class Node:
    tag: str
    attrs: dict = field(default_factory=dict)
    start: int = 0
    raw_tag: str = ''
    children: list = field(default_factory=list)

    def text(self):
        return ''.join(child.text() if isinstance(child, Node) else unescape(child[1]) for child in self.children)

class Document(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=False)
        self.root = Node('root')
        self.stack = [self.root]
        self.offsets = [0] + [m.end() for m in re.finditer('\n', source)]
        self.feed(source)

    def position(self):
        line, column = self.getpos()
        return self.offsets[line - 1] + column

    def handle_starttag(self, tag, attrs):
        node = Node(tag, dict(attrs), self.position(), self.get_starttag_text())
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID:
            self.stack.pop()

    def handle_endtag(self, tag):
        for index in range(len(self.stack) - 1, 0, -1):
            if self.stack[index].tag == tag:
                self.stack = self.stack[:index]
                return

    def raw_text(self, value):
        parent = self.stack[-1]
        position = self.position()
        if parent.children and isinstance(parent.children[-1], tuple) and parent.children[-1][0] + len(parent.children[-1][1]) == position:
            start, old = parent.children[-1]
            parent.children[-1] = (start, old + value)
        else:
            parent.children.append((position, value))

    def handle_data(self, data): self.raw_text(data)
    def handle_entityref(self, name): self.raw_text('&'+name+';')
    def handle_charref(self, name): self.raw_text('&#'+name+';')

def protected(node):
    return node.attrs.get('translate') == 'no' or 'notranslate' in node.attrs.get('class', '').split()

def academic_record(node, ancestors, filename):
    classes = set(node.attrs.get('class', '').split())
    if classes & RECORD_CLASSES or node.attrs.get('id') in RECORD_IDS:
        return True
    if node.tag in {'math', 'code', 'pre', 'var', 'cite'} or node.attrs.get('role') == 'math':
        return True
    if node.tag == 'a' and node.attrs.get('href', '').startswith(('mailto:', 'tel:')):
        return True
    # Protect complete labels so inline-flex controls keep their original spacing.
    if node.tag in {'a', 'button', 'span'} and any(pattern.search(node.text()) for pattern in [TECHNICAL, CHEMICALS, BLENDS]):
        return True
    if any('formula' in cls or 'equation' in cls for cls in classes):
        return True
    if any('paper-list' in a.attrs.get('class', '').split() for a in ancestors):
        return True
    if node.tag in {'h1', 'h2', 'h3', 'h4', 'a'} and 'Physics-Guided Descriptor Modeling of MXene for Thermal' in ' '.join(node.text().split()):
        return True
    if filename == 'undergraduate-project.html' and node.tag == 'h1':
        return True
    if node.tag in {'h2', 'h3'} and any('poster-copy' in a.attrs.get('class', '').split() for a in ancestors):
        return True
    if node.tag == 'li' and any('supervision-list' in a.attrs.get('class', '').split() for a in ancestors):
        return True
    # Scientific notation can be split across sub/sup tags.
    if node.tag in {'p', 'span', 'strong', 'h3', 'h4', 'dt', 'dd', 'td'}:
        value = ''.join(node.text().split())
        if CHEMICALS.fullmatch(value):
            return True
    return False

def excluded_tag(raw):
    match = re.search(r'\bclass\s*=\s*([\'"])(.*?)\1', raw, re.S | re.I)
    if match:
        raw = raw[:match.start(2)] + match[2] + ' notranslate' + raw[match.end(2):]
    else:
        raw = raw[:-1] + ' class="notranslate">'
    for key, value in [('translate', 'no'), ('lang', 'en')]:
        pattern = re.compile(r'\b'+key+r'\s*=\s*([\'"])(.*?)\1', re.S | re.I)
        if pattern.search(raw):
            raw = pattern.sub(key+'="'+value+'"', raw, count=1)
        else:
            raw = raw[:-1] + ' '+key+'="'+value+'">'
    return raw

def protect_source(source, filename):
    doc = Document(source)
    edits = []
    def visit(node, ancestors):
        if node.tag in SKIP or protected(node):
            return
        if academic_record(node, ancestors, filename):
            edits.append((node.start, node.start+len(node.raw_tag), excluded_tag(node.raw_tag)))
            return
        for child in node.children:
            if isinstance(child, Node):
                visit(child, ancestors+[node])
                continue
            start, raw = child
            matches = sorted((m.start(), m.end()) for pattern in [TECHNICAL, CHEMICALS, BLENDS, PEOPLE] for m in pattern.finditer(raw))
            ranges = []
            for begin, end in matches:
                if ranges and begin < ranges[-1][1]:
                    ranges[-1] = (ranges[-1][0], max(end, ranges[-1][1]))
                else:
                    ranges.append((begin,end))
            for begin, end in ranges:
                edits.append((start+begin, start+end, '<span class="notranslate" data-scientific-term translate="no" lang="en">'+raw[begin:end]+'</span>'))
    visit(doc.root, [])
    for start, end, replacement in sorted(edits, reverse=True):
        source = source[:start]+replacement+source[end:]
    return source, len(edits)

def main():
    changed = 0
    for path in sorted(ROOT.glob('*.html')):
        original = path.read_text()
        if 'data-rlk-header' not in original:
            continue
        result, count = protect_source(original, path.name)
        if result != original:
            path.write_text(result)
            changed += 1
            print(f'{path.name}: {count} protected records/terms')
    print(f'Updated {changed} pages; English text is unchanged.')

if __name__ == '__main__': main()
