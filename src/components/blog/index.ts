import XPostEmbed from '../XPostEmbed.astro';
import ArchiveLinkCard from '../quotes/ArchiveLinkCard.astro';
import ExtLinkCard from '../quotes/ExtLinkCard.astro';
import QuoteCallout from '../quotes/QuoteCallout.astro';
import YouTubeEmbed from '../quotes/YouTubeEmbed.astro';
import PostBig from './PostBig.astro';
import PostDetails from './PostDetails.astro';
import PostFigure from './PostFigure.astro';
import PostImageRow from './PostImageRow.astro';

/** tina/config.ts の本文テンプレート名 -> Astro コンポーネント (MDX の components に渡す) */
export const postComponents = {
  Big: PostBig,
  Callout: QuoteCallout,
  Details: PostDetails,
  Figure: PostFigure,
  ImageRow: PostImageRow,
  ExtLinkCard,
  ArchiveLinkCard,
  XPost: XPostEmbed,
  YouTube: YouTubeEmbed,
};
