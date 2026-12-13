import { Link, useParams } from 'react-router-dom';
import { PageMeta } from '@/components/ui/PageMeta';
import data from '../studyGuides.json';
import './guides.css';

export default function GuidesPage() {
  const { slug } = useParams();
  const guide = data.guides.find(item => item.slug === slug);
  const page = guide ?? data;
  return (
    <article className="study-reader">
      <PageMeta title={page.title} description={page.description}
        canonicalPath={guide ? '/guides/' + guide.slug : '/guides'}
        noindex={Boolean(slug && !guide)} ogType={guide ? 'article' : 'website'} />
      <nav aria-label="Breadcrumb"><Link to="/">Boardly</Link> / <Link to="/guides">Guides</Link></nav>
      {slug && !guide && <p>That guide could not be found. Choose a guide below.</p>}
      <h1>{page.title}</h1>
      {!guide ? <>
        <p>{data.description}</p>
        <div className="study-cards">
          {data.guides.map((item, index) => <Link to={'/guides/' + item.slug} key={item.slug}>
            <small>0{index + 1} / {item.subjects.join(' · ')}</small>
            <h2>{item.title}</h2><p>{item.description}</p>
          </Link>)}
        </div>
      </> : <>
        <p className="study-credit">{data.author} · Published <time dateTime={data.date}>{data.date}</time></p>
        {guide.sections.map(section => <section key={section.heading}>
          <h2>{section.heading}</h2>
          {section.paragraphs.map(p => <p key={p}>{p}</p>)}
        </section>)}
        <h2>Frequently asked questions</h2>
        {guide.faq.map(item => <section key={item.q}><h3>{item.q}</h3><p>{item.a}</p></section>)}
        <h2>Practice by subject</h2>
        <div className="study-links">{guide.subjects.map(name =>
          <Link key={name} to={'/mcqs/' + name.toLowerCase()}>{name} MCQs</Link>)}</div>
        <h2>Related guides</h2>
        {data.guides.filter(item => guide.related.includes(item.slug)).map(item =>
          <p key={item.slug}><Link to={'/guides/' + item.slug}>{item.title}</Link></p>)}
        <h2>Official references</h2>
        <div className="study-links">{guide.sources.map(source =>
          <a key={source.url} href={source.url}>{source.label}</a>)}</div>
      </>}
    </article>
  );
}
