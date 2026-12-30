import unittest
from unittest.mock import patch
import audit_opportunities as a

class Audit(unittest.TestCase):
    def test_variants(self):
        url='https://jobs.lever.co/meesho/a-b'
        self.assertEqual(a.posting(url),a.posting(url+'/apply?x=1'))
        self.assertFalse(a.posting('https://jobs.lever.co.example.org/meesho/a-b'))
    def test_pages(self):
        url='https://example.org/job/1'
        for code,dest,html,result in [(200,url,'<main>This position has been filled.</main>','soft-closed'),
            (200,url,'<script>This position has been filled.</script>','unknown'),
            (200,'https://example.org/careers','','redirect'),(404,url,'','gone'),(403,url,'','unknown'),(429,url,'','unknown'),(500,url,'','unknown')]:
            with patch.object(a,'fetch',return_value=(code,dest,html)):
                self.assertEqual(a.inspect_page(url),result)
    def test_missing_not_proof(self):
        with patch.object(a,'board',return_value={'other'}),patch.object(a,'inspect_page',return_value='unknown'):
            self.assertEqual(a.audit([{'id':'job','officialUrl':'https://jobs.lever.co/foo/bar'}])[0][1],'missing-unconfirmed')
    def test_deadline(self):
        self.assertTrue(a.overdue({'deadline':'2020-01-01'}))
        self.assertFalse(a.overdue({'deadline':'Unspecified'}))
