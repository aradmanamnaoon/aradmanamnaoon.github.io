from __future__ import annotations

import importlib.util
import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("build_site", ROOT / "scripts" / "build_site.py")
assert SPEC is not None and SPEC.loader is not None
build_site = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = build_site
SPEC.loader.exec_module(build_site)


class PortfolioGeneratorTests(unittest.TestCase):
    def test_flagship_projects_are_first_and_keep_the_archive(self) -> None:
        projects = build_site.load_projects(ROOT)
        ids = [project["id"] for project in projects]
        self.assertEqual(
            ids[:3],
            [
                "persian-lm-from-scratch",
                "medical-image-segmentation",
                "ai-research-assistant-platform",
            ],
        )
        self.assertEqual(len(ids), len(set(ids)))
        self.assertTrue({
            "persian-lm-from-scratch",
            "medical-image-segmentation",
            "ai-research-assistant-platform",
            "psychology-research-atlas",
            "psylex-studio",
            "emotion-appraisal-video-audit",
            "survey-response-integrity",
            "psoriasis-wellbeing-audit",
        }.issubset(set(ids)))
        self.assertIn('psychology-research-atlas', ids)
        self.assertIn("psylex-studio", ids)
        self.assertNotIn('messy2json-qwen-0.5b-lora', ids)

    def test_metric_renderer_escapes_untrusted_text(self) -> None:
        result = build_site.render_project_metrics(
            {"metrics": [{"value": "<script>", "label": "held-out result"}]}
        )
        self.assertIn("&lt;script&gt;", result)
        self.assertNotIn("<script>", result)

    def test_research_evidence_includes_methods_and_limits(self) -> None:
        projects = build_site.load_projects(ROOT)
        rendered = build_site.render_research_projects(projects)
        self.assertIn("0.8821", rendered)
        self.assertIn("author-reported validation Dice", rendered)
        self.assertIn("No external clinical validation is claimed", rendered)
        self.assertIn("14.52", rendered)
        self.assertIn("134.994M", rendered)
        self.assertIn("stored checkpoint elements", rendered)
        self.assertIn("134,994,432 tensor elements", rendered)
        self.assertIn("Runtime weight sharing", rendered)
        self.assertIn("103", rendered)

    def test_skills_page_comes_from_cv_knowledge_base(self) -> None:
        rendered = build_site.render_skills_directory(ROOT)
        for skill in ("Python", "SQL", "Flutter", "PyQt6", "Humanities Data Analysis",
                      "Classical Machine Learning", "Random forests", "Linear regression",
                      "k-means clustering", "Cross-validation", "scikit-learn"):
            self.assertIn(skill.lower(), rendered.lower())

    def test_skills_progressive_explorer_is_preserved(self) -> None:
        page = (ROOT / "skills" / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="skills-explorer" class="skills-explorer" hidden', page)
        self.assertIn('id="skills-query"', page)
        self.assertIn('data-skill-area="humanities"', page)
        self.assertIn('/assets/js/skills-experience.js', page)
        self.assertIn('/assets/css/skills-experience.css', page)
        self.assertIn('id="statistics_and_humanities_data"', page)
        self.assertIn('id="medical_imaging"', page)

    def test_homepage_skills_navigation_uses_full_directory(self) -> None:
        page = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertNotIn('href="#skills"', page)
        self.assertIn('href="/skills/"', page)
        self.assertIn("/assets/js/brand-icons.js", page)

    def test_all_skill_icons_are_available(self) -> None:
        source = (ROOT / "assets" / "js" / "skills-experience.js").read_text(encoding="utf-8")
        inventory = (ROOT / "skills" / "index.html").read_text(encoding="utf-8")
        for key in ("medical_imaging", "deep_learning", "classical_machine_learning",
                    "statistics_and_humanities_data", "programming", "rag",
                    "mobile_development", "software_and_delivery", "libraries_and_tools"):
            self.assertIn(key + ":", source)
        self.assertIn('id="libraries_and_tools"', inventory)

    def test_skills_page_is_readable_and_accessible(self) -> None:
        page = (ROOT / "skills" / "index.html").read_text(encoding="utf-8")
        self.assertIn('class="breadcrumbs shell"', page)
        self.assertIn('body > .skip-link:focus-visible', page)
        self.assertIn('background:#1c232d', page)
        self.assertIn('grid-template-columns:1fr', page)
        self.assertIn('id="classical_machine_learning"', page)
        self.assertIn('LLM Tools:', page)
        self.assertIn('inventory-card inventory-tools', page)
        self.assertIn('grid-column:1 / -1', page)
        self.assertIn('overflow-wrap:break-word', page)
        self.assertIn('grid-template-columns:repeat(6,minmax(0,1fr))', page)
        self.assertIn('grid-column:span 3', page)
        self.assertIn('#software_and_delivery { grid-column:1 / -1; }', page)

    def test_projects_experience_stays_in_generated_archive(self) -> None:
        page = build_site.render_paginated_projects(build_site.load_projects(ROOT))
        self.assertIn("window.portfolioArchive", page)
        self.assertIn("portfolio:archive-rendered", page)
        self.assertIn("visibleProjects.slice", page)
        self.assertIn("No projects match", page)
        self.assertIn("matchesTopic", page)

    def test_homepage_focus_and_source_summaries(self) -> None:
        projects = build_site.load_projects(ROOT)
        rendered = build_site.render_home_projects(projects)
        self.assertIn("3D cardiac MRI segmentation with PyTorch and MONAI", rendered)
        self.assertIn("Independent file-metadata check only", rendered)
        self.assertIn("published count differs from the model card", rendered)
        self.assertIn("Offline tests verify software behavior", rendered)
        self.assertNotIn("volumetric cardiac MRI segmentation pipeline using PyTorch", rendered)
        home = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn("AI engineering.", home)
        self.assertIn("For brain &amp; behavior.", home)
        self.assertIn("research-collaboration", home)
        self.assertNotIn('<img src="/assets/images/ai-psychology-neuroscience-map.svg"', home)
        self.assertIn("neuroscience and psychology", home)
        for focus_id in ("research-neuroscience", "research-psychology", "research-methods", "research-ai"):
            self.assertIn('id="' + focus_id + '"', home)
        self.assertEqual(home.count('class="story-panel"'), 6)
        self.assertIn("og-image.jpg", home)
        self.assertNotIn("https://github.com/AradMn", home)
        discovery = (ROOT / "llms.txt").read_text(encoding="utf-8")
        self.assertIn("## Scientific direction: neuroscience and psychology", discovery)
        for topic in ("Neuroscience", "Psychology", "Behavioral research methods"):
            self.assertIn(topic, discovery)
        for forbidden in ("neuroimaging", "computational neuroscience", "neuroinformatics", "neuropharmacology", "brain genomics"):
            self.assertNotIn(forbidden, home.lower())
            self.assertNotIn(forbidden, discovery.lower())

    def test_cv_knowledge_base_copies_remain_in_sync(self) -> None:
        self.assertEqual(
            (ROOT / "assets" / "cv" / "cv-knowledge-base.json").read_bytes(),
            (ROOT / "assets" / "data" / "cv-knowledge-base.json").read_bytes(),
        )

    def test_page_markers_replace_only_generated_content(self) -> None:
        template = "before<!-- START -->old<!-- END -->after"
        rendered = build_site.inject_generated_page(
            template, "<!-- START -->", "<!-- END -->", "new"
        )
        self.assertEqual(rendered, "before<!-- START -->\nnew\n<!-- END -->after")

    def test_featured_case_studies_have_unique_seo_routes_and_evidence(self) -> None:
        projects = build_site.load_projects(ROOT)
        studies = [project for project in projects if project.get("caseStudy")]
        slugs = [project["slug"] for project in studies]
        expected_custom_slugs = {
            "emotion-appraisal-video-audit",
            "survey-response-integrity",
            "psoriasis-wellbeing-audit",
        }
        self.assertTrue(expected_custom_slugs.issubset(set(slugs)))
        self.assertEqual(len(slugs), len(set(slugs)))
        self.assertTrue((ROOT / "projects" / "psychology-data-audit" / "index.html").is_file())
        for project in studies:
            study = project["caseStudy"]
            self.assertRegex(project["slug"], r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
            self.assertGreaterEqual(len(study["description"]), 60)
            self.assertGreaterEqual(len(study["approach"]), 3)
            self.assertGreaterEqual(len(study["results"]), 2)
            self.assertGreaterEqual(len(study["limitations"]), 50)

    def test_approved_custom_pages_survive_site_generation(self) -> None:
        from project_pages import generate

        projects = build_site.load_projects(ROOT)
        slugs = {
            "emotion-appraisal-video-audit",
            "survey-response-integrity",
            "psoriasis-wellbeing-audit",
        }
        bespoke = [project for project in projects if project.get("slug") in slugs]
        self.assertEqual({project["slug"] for project in bespoke}, slugs)
        self.assertTrue(all(project.get("customPage") is True for project in bespoke))

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for project in bespoke:
                target = root / "projects" / project["slug"] / "index.html"
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text("ORIGINAL BESPOKE PROJECT PAGE", encoding="utf-8")

            routes = generate(root, bespoke, build_site.SITE_URL, False, build_site.atomic_write)
            self.assertEqual(set(routes), {f"/projects/{slug}/" for slug in slugs})
            for slug in slugs:
                page = root / "projects" / slug / "index.html"
                self.assertEqual(page.read_text(encoding="utf-8"), "ORIGINAL BESPOKE PROJECT PAGE")

    def test_approved_custom_pages_and_public_downloads_exist(self) -> None:
        slugs = (
            "emotion-appraisal-video-audit",
            "survey-response-integrity",
            "psoriasis-wellbeing-audit",
        )
        required_downloads = (
            "report-en.pdf", "report-en.docx", "aggregate-results.csv",
            "variable-dictionary.csv", "analysis.py", "requirements.txt",
            "REPRODUCIBILITY.md", "references.bib",
        )
        for slug in slugs:
            base = ROOT / "projects" / slug
            for path in (
                base / "index.html",
                base / "assets" / "insights.css",
                base / "assets" / "insights.js",
                base / "assets" / "project-data.js",
                *(base / "downloads" / name for name in required_downloads),
            ):
                with self.subTest(slug=slug, file=str(path.relative_to(ROOT))):
                    self.assertTrue(path.is_file(), f"Required project asset missing: {path}")
            for filename in ("raw.csv", "raw.sav", "full_data.csv", "datafile.csv"):
                self.assertFalse((base / "downloads" / filename).exists())

    def test_published_custom_page_metadata_is_search_indexable(self) -> None:
        slugs = (
            "emotion-appraisal-video-audit",
            "survey-response-integrity",
            "psoriasis-wellbeing-audit",
        )
        for slug in slugs:
            source = (ROOT / "projects" / slug / "index.html").read_text(encoding="utf-8")
            url = f"https://aradmanamnaoon.github.io/projects/{slug}/"
            with self.subTest(slug=slug):
                self.assertIn('lang="en"', source)
                self.assertIn('name="robots"', source)
                self.assertNotIn("noindex,nofollow", source)
                self.assertIn(f'rel="canonical" href="{url}"', source)
                self.assertIn(f'property="og:url" content="{url}"', source)
                self.assertIn("og:image", source)

    def test_project_detail_template_contains_unique_metadata_and_breadcrumbs(self) -> None:
        from project_pages import render

        project = next(
            item for item in build_site.load_projects(ROOT)
            if item["id"] == "medical-image-segmentation"
        )
        page = render(project, build_site.SITE_URL)
        self.assertIsNotNone(page)
        assert page is not None
        self.assertIn("rel=\"canonical\"", page)
        self.assertIn("og:title", page)
        self.assertIn('"@type": "BreadcrumbList"', page)
        self.assertIn("0.8821", page)
        self.assertIn("not a diagnostic device", page)

    def test_project_actions_link_to_internal_case_study_and_public_source(self) -> None:
        project = next(
            item for item in build_site.load_projects(ROOT)
            if item["id"] == "persian-lm-from-scratch"
        )
        actions = build_site.project_actions(project)
        self.assertEqual(actions[0]["url"], "/projects/persian-gpt-from-scratch/")
        self.assertFalse(actions[0]["external"])
        self.assertTrue(actions[1]["external"])

    def test_utility_pages_are_noindex_and_search_remains_current(self) -> None:
        from utility_pages import render, search_entries

        projects = build_site.load_projects(ROOT)
        entries = search_entries(projects)
        urls = [item["url"] for item in entries]
        self.assertEqual(len(entries), 3 + len(projects))
        self.assertIn("/projects/3d-cardiac-mri-segmentation/", urls)
        self.assertIn("/projects/#cohortseal", urls)
        self.assertIn("/skills/", urls)
        self.assertNotIn("/research/", urls)
        self.assertNotIn("/404.html", urls)
        for kind in ("404", "offline", "search"):
            page = render(kind, projects)
            self.assertIn('name="robots" content="noindex, follow"', page)
            self.assertIn('action="/search/"', page)
            self.assertIn('href="/projects/#research-directions"', page)
            self.assertNotIn('rel="canonical"', page)

    def test_utility_routes_are_excluded_from_sitemap(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            build_site.generate_sitemap(root, False, ["/projects/test-case/"])
            urls = [node.text for node in ET.parse(root / "sitemap.xml").iter()
                    if node.tag.endswith("loc")]
        self.assertIn(build_site.SITE_URL + "/projects/test-case/", urls)
        self.assertTrue({build_site.SITE_URL + route for route in
                         ("/404.html", "/offline.html", "/search/", "/research/")}.isdisjoint(urls))

    def test_research_evidence_and_motion_sources_survive_rebuilds(self) -> None:
        projects_page = (ROOT / "projects" / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="research-directions"', projects_page)
        self.assertIn('<!-- AUTO:RESEARCH_PROJECTS:START -->', projects_page)
        self.assertIn('id="evidence-medical-image-segmentation"', projects_page)
        self.assertIn('href="/projects/3d-cardiac-mri-segmentation/"', projects_page)
        self.assertIn('href="/assets/css/motion.css?v=20261011-motion-exp-v9"', projects_page)
        from project_pages import render
        case_study = render(build_site.load_projects(ROOT)[0], build_site.SITE_URL)
        assert case_study is not None
        self.assertIn('href="/assets/css/motion.css?v=20261011-motion-exp-v9"', case_study)
        self.assertNotIn('href="/research/"', case_study)


if __name__ == "__main__":
    unittest.main()
