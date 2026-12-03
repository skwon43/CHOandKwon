import Image from "next/image";
import Link from "next/link";
import { audioPocMessages } from "../i18n/audio-poc-messages";
import { discoveryMessages } from "../i18n/discovery-messages";
import { communitySteps, defaultLocale, messages } from "../i18n/messages";
import { venueMessages } from "../i18n/venue-messages";
import AccountNav from "./account-nav";

const content = messages[defaultLocale];

export default function Home() {
  return (
    <>
      <header className="site-header">
        <div className="content-width flex flex-wrap items-center justify-between gap-4">
          <div className="wordmark">
            <span className="wordmark-mark" aria-hidden="true" />
            {content.productName}
          </div>
          <div className="header-actions flex-wrap">
            <span className="prototype-status">{content.prototypeStatus}</span>
            <AccountNav />
          </div>
        </div>
      </header>

      <main>
        <section className="hero" aria-labelledby="welcome-heading">
          <Image
            className="hero-image"
            src="/underground-stage.webp"
            alt=""
            fill
            preload
            unoptimized
          />
          <div className="content-width hero-content">
            <h1 id="welcome-heading">{content.headline}</h1>
            <p>{content.description}</p>
            <div className="flex flex-wrap gap-3">
              <Link className="loop-link" href="/venue">
                {venueMessages[defaultLocale].enter}
              </Link>
              <Link className="loop-link" href="/discover" prefetch={false}>
                {discoveryMessages[defaultLocale].discover}
              </Link>
              <a className="loop-link" href="#community-loop">
                {content.loopLink}
              </a>
              <Link className="loop-link" href="/audio-poc">
                {audioPocMessages[defaultLocale].openDemo}
              </Link>
            </div>
          </div>
        </section>

        <section
          id="community-loop"
          className="content-width loop"
          aria-labelledby="loop-heading"
          tabIndex={-1}
        >
          <h2 id="loop-heading">{content.loopHeading}</h2>
          <ol className="loop-steps">
            {communitySteps.map((step) => (
              <li key={step}>
                <h3>{content.steps[step].title}</h3>
                <p>{content.steps[step].description}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}
