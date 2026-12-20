type Source = { src: string; srcDoc?: never } | { srcDoc: string; src?: never };

type Props = Source & {
  title: string;
  onDocument?: (document: Document) => void;
};

/** Give the editor access to the rendered blocks while keeping scripts and form submissions out of previews. */
export default function PublicationFrame({ title, onDocument, ...source }: Props) {
  return (
    <iframe {...source} title={title} sandbox="allow-same-origin" referrerPolicy="no-referrer"
      onLoad={event => {
        const page = event.currentTarget.contentDocument;
        if (page) onDocument?.(page);
      }}
    />
  );
}
