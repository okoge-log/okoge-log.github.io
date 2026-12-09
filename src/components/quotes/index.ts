import XPostEmbed from '../XPostEmbed.astro';
import PostBig from '../blog/PostBig.astro';
import PostDetails from '../blog/PostDetails.astro';
import PostImageRow from '../blog/PostImageRow.astro';
import ArchiveLinkCard from './ArchiveLinkCard.astro';
import ExtLinkCard from './ExtLinkCard.astro';
import QuoteCallout from './QuoteCallout.astro';
import QuoteFigure from './QuoteFigure.astro';
import YouTubeEmbed from './YouTubeEmbed.astro';

/** tina/config.ts の語録本文テンプレート名 → Astro コンポーネント */
export const quoteComponents = {
  Big: PostBig,
  Callout: QuoteCallout,
  Details: PostDetails,
  Figure: QuoteFigure,
  ImageRow: PostImageRow,
  ExtLinkCard,
  ArchiveLinkCard,
  XPost: XPostEmbed,
  YouTube: YouTubeEmbed,
};
