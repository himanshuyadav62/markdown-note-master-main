import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import Placeholder from '@tiptap/extension-placeholder';
import TextAlign from '@tiptap/extension-text-align';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { 
  TextBIcon, 
  TextItalicIcon, 
  TextUnderlineIcon, 
  TextStrikethroughIcon,
  ListBulletsIcon,
  ListNumbersIcon,
  QuotesIcon,
  CodeIcon,
  TextAlignLeftIcon,
  TextAlignCenterIcon,
  TextAlignRightIcon,
  LinkIcon,
  ImageIcon
} from '@phosphor-icons/react';
import { useEffect } from 'react';
import { toast } from 'sonner';

const ALLOWED_LINK_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);

function isSafeLinkUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return ALLOWED_LINK_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

interface RichTextEditorProps {
  content: string;
  onChange: (content: string) => void;
  placeholder?: string;
}

const handleImagePaste = (editor: any, items: DataTransferItemList | undefined) => {
  if (!items) return false;

  for (const element of items) {
    if (element.type.includes('image')) {
      const file = element.getAsFile();
      if (file) {
        const reader = new FileReader();
        reader.onload = (e) => {
          const src = e.target?.result as string;
          if (editor) {
            editor.chain().focus().setImage({ src }).run();
          }
        };
        reader.readAsDataURL(file);
      }
      return true;
    }
  }
  return false;
};

const handleImageDrop = (view: any, editor: any, files: FileList | undefined, clientX: number, clientY: number) => {
  if (!files || files.length === 0) return false;

  const file = files[0];
  if (file.type.includes('image')) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const src = e.target?.result as string;
      if (editor) {
        const { schema } = view.state;
        const coordinates = view.posAtCoords({ left: clientX, top: clientY });
        if (coordinates) {
          const node = schema.nodes.image.create({ src });
          const transaction = view.state.tr.insert(coordinates.pos, node);
          view.dispatch(transaction);
        }
      }
    };
    reader.readAsDataURL(file);
    return true;
  }
  return false;
};

export function RichTextEditor({ content, onChange, placeholder }: Readonly<RichTextEditorProps>) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [1, 2, 3]
        },
        // Disable built-in link/underline to avoid duplicate extension names; we add configured versions below
        link: false,
        underline: false
      }),
      Image.configure({
        inline: true,
        allowBase64: true,
        HTMLAttributes: {
          class: 'rounded-lg max-w-full h-auto my-4'
        }
      }),
      Link.configure({
        openOnClick: false,
        HTMLAttributes: {
          class: 'text-accent underline cursor-pointer'
        }
      }),
      Underline,
      Placeholder.configure({
        placeholder: placeholder || 'Start writing...'
      }),
      TextAlign.configure({
        types: ['heading', 'paragraph']
      })
    ],
    content,
    editorProps: {
      attributes: {
        class: 'prose prose-sm max-w-none focus:outline-none'
      },
      handlePaste: (_view, event) => {
        const handled = handleImagePaste(editor, event.clipboardData?.items);
        if (handled) {
          event.preventDefault();
        }
        return handled;
      },
      handleDrop: (view, event) => {
        const handled = handleImageDrop(view, editor, event.dataTransfer?.files, event.clientX, event.clientY);
        if (handled) {
          event.preventDefault();
        }
        return handled;
      }
    },
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    }
  });

  useEffect(() => {
    if (editor && content !== editor.getHTML()) {
      editor.commands.setContent(content);
    }
  }, [content, editor]);

  if (!editor) {
    return null;
  }

  const addImage = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (file) {
        const reader = new FileReader();
        reader.onload = (e) => {
          const src = e.target?.result as string;
          editor.chain().focus().setImage({ src }).run();
        };
        reader.readAsDataURL(file);
      }
    };
    input.click();
  };

  const setLink = () => {
    const previousUrl = editor.getAttributes('link').href;
    const url = globalThis.prompt('Enter URL:', previousUrl);

    if (url === null) {
      return;
    }

    const trimmedUrl = url.trim();
    if (trimmedUrl === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }

    if (!isSafeLinkUrl(trimmedUrl)) {
      toast.error('Please enter a valid http, https, mailto, tel, or relative URL.');
      return;
    }

    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmedUrl }).run();
  };

  const renderFormattingToolbar = () => (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleBold().run()}
        className={editor.isActive('bold') ? 'bg-accent/20' : ''}
        aria-label="Bold"
        title="Bold"
      >
        <TextBIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleItalic().run()}
        className={editor.isActive('italic') ? 'bg-accent/20' : ''}
        aria-label="Italic"
        title="Italic"
      >
        <TextItalicIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        className={editor.isActive('underline') ? 'bg-accent/20' : ''}
        aria-label="Underline"
        title="Underline"
      >
        <TextUnderlineIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleStrike().run()}
        className={editor.isActive('strike') ? 'bg-accent/20' : ''}
        aria-label="Strikethrough"
        title="Strikethrough"
      >
        <TextStrikethroughIcon size={18} aria-hidden="true" />
      </Button>
    </>
  );

  const renderHeadingToolbar = () => (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
        className={editor.isActive('heading', { level: 1 }) ? 'bg-accent/20' : ''}
        aria-label="Heading 1"
        title="Heading 1"
      >
        H1
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        className={editor.isActive('heading', { level: 2 }) ? 'bg-accent/20' : ''}
        aria-label="Heading 2"
        title="Heading 2"
      >
        H2
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
        className={editor.isActive('heading', { level: 3 }) ? 'bg-accent/20' : ''}
        aria-label="Heading 3"
        title="Heading 3"
      >
        H3
      </Button>
    </>
  );

  const renderListToolbar = () => (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        className={editor.isActive('bulletList') ? 'bg-accent/20' : ''}
        aria-label="Bullet list"
        title="Bullet list"
      >
        <ListBulletsIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        className={editor.isActive('orderedList') ? 'bg-accent/20' : ''}
        aria-label="Numbered list"
        title="Numbered list"
      >
        <ListNumbersIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
        className={editor.isActive('blockquote') ? 'bg-accent/20' : ''}
        aria-label="Blockquote"
        title="Blockquote"
      >
        <QuotesIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().toggleCode().run()}
        className={editor.isActive('code') ? 'bg-accent/20' : ''}
        aria-label="Inline code"
        title="Inline code"
      >
        <CodeIcon size={18} aria-hidden="true" />
      </Button>
    </>
  );

  const renderAlignToolbar = () => (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().setTextAlign('left').run()}
        className={editor.isActive({ textAlign: 'left' }) ? 'bg-accent/20' : ''}
        aria-label="Align left"
        title="Align left"
      >
        <TextAlignLeftIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().setTextAlign('center').run()}
        className={editor.isActive({ textAlign: 'center' }) ? 'bg-accent/20' : ''}
        aria-label="Align center"
        title="Align center"
      >
        <TextAlignCenterIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => editor.chain().focus().setTextAlign('right').run()}
        className={editor.isActive({ textAlign: 'right' }) ? 'bg-accent/20' : ''}
        aria-label="Align right"
        title="Align right"
      >
        <TextAlignRightIcon size={18} aria-hidden="true" />
      </Button>
    </>
  );

  const renderMediaToolbar = () => (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={setLink}
        className={editor.isActive('link') ? 'bg-accent/20' : ''}
        aria-label="Insert or edit link"
        title="Insert or edit link"
      >
        <LinkIcon size={18} aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        onClick={addImage}
        aria-label="Insert image"
        title="Insert image"
      >
        <ImageIcon size={18} aria-hidden="true" />
      </Button>
    </>
  );

  return (
    <div className="flex flex-col h-full">
      <div className="border-b border-border p-2 flex flex-wrap gap-1 bg-muted/30 shrink-0 sticky top-0 z-10">
        {renderFormattingToolbar()}
        <Separator orientation="vertical" className="h-8 mx-1" />
        {renderHeadingToolbar()}
        <Separator orientation="vertical" className="h-8 mx-1" />
        {renderListToolbar()}
        <Separator orientation="vertical" className="h-8 mx-1" />
        {renderAlignToolbar()}
        <Separator orientation="vertical" className="h-8 mx-1" />
        {renderMediaToolbar()}
      </div>

      <div className="flex-1 overflow-auto p-6">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
