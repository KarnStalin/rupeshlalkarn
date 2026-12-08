import unittest
from scripts.protect_scientific_english import Document, protect_source

class TranslationProtectionTests(unittest.TestCase):
    def assertProtected(self, source, expected):
        result, count = protect_source(source, 'research.html')
        self.assertGreater(count, 0)
        self.assertEqual(Document(source).root.text(), Document(result).root.text())
        self.assertIn(expected, result)
        self.assertEqual(protect_source(result, 'research.html'), (result, 0))
        return result

    def test_materials_are_protected_while_the_surrounding_prose_can_translate(self):
        result = self.assertProtected('<p>I study Ti₃CNTₓ MXenes and Mn₃Al₂Ge₃O₁₂.</p>', 'lang="en">Ti₃CNTₓ</span>')
        self.assertIn('lang="en">MXenes</span>', result)
        self.assertIn('lang="en">Mn₃Al₂Ge₃O₁₂</span>', result)
        self.assertTrue(result.startswith('<p>I study '))
        self.assertIn(' and ', result)

    def test_complete_citation_is_protected_without_changing_its_markup(self):
        source = '<article class="publication"><h3>A scientific title</h3><p>Author · Journal · 2026</p><a href="https://doi.org/example">DOI</a></article>'
        result = self.assertProtected(source, 'class="publication notranslate" translate="no" lang="en"')
        self.assertIn('<h3>A scientific title</h3>', result)
        self.assertNotIn('<span', result)

    def test_formulas_remain_intact_across_subscript_markup(self):
        self.assertProtected('<div class="formula">Mn<sub>3</sub>Al<sub>2</sub>Ge<sub>3</sub>O<sub>12</sub></div>', 'class="formula notranslate" translate="no" lang="en"')

    def test_names_entities_and_line_breaks_are_preserved(self):
        self.assertProtected('<p>Prairie View A&amp;M\nUniversity and Dr. Gururaj M. Neelgund</p>', 'lang="en">Prairie View A&amp;M\nUniversity</span>')

    def test_scripts_metadata_and_previously_excluded_content_are_not_rewritten(self):
        source = '<head><title>MXene</title><script>const x="MXene";</script></head><p translate="no">MXene</p>'
        self.assertEqual(protect_source(source, 'research.html'), (source, 0))

    def test_report_abstracts_and_email_addresses_stay_verbatim(self):
        self.assertProtected('<p class="grant-abstract">The original report abstract.</p>', 'class="grant-abstract notranslate"')
        result = self.assertProtected('<a href="mailto:rkarn@pvamu.edu">rkarn@pvamu.edu</a>', 'translate="no" lang="en"')
        self.assertIn('>rkarn@pvamu.edu</a>', result)

if __name__ == '__main__': unittest.main()
