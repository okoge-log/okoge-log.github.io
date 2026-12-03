export interface DatabaseItem {
  id: string;
  title: string;
  category: string;
  tags: string[];
  publicImageUrl: string;
  summary: string;
  updatedAt: string;
  relatedBlogSlug?: string;
}

export interface CallEntry {
  caller: string;
  target: string;
  callName: string;
  firstPerson?: string;
  note?: string;
}
