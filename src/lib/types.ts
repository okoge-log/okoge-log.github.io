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

export interface CallTableBrand {
  id: string;
  name: string;
  color?: string;
  no?: number | null;
}

export interface CallTableUnit {
  id: string;
  name: string;
  color?: string;
  no?: number | null;
  brandIds: string[];
}

export interface CallTableCharacter {
  id: string;
  name: string;
  no?: number | null;
  age?: number | null;
  thumb?: string;
  firstPerson?: string;
  brandIds: string[];
  unitIds: string[];
}

export interface CallTableBundle {
  items: CallEntry[];
  characters?: CallTableCharacter[];
  masters?: {
    brands: CallTableBrand[];
    units: CallTableUnit[];
  };
}
