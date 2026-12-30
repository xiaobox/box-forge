import * as Dialog from "@radix-ui/react-dialog";
import { ForgeDialogCloseButton } from "../../../shared/components/forge";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string | null;
  alt?: string;
}

/**
 * 极简图片放大预览 —— 输入素材区点缩略图触发。
 * 没有下载/删除/元数据；那些归 Library 的 AssetPreviewModal。
 * ESC / 点遮罩 / 点 X 关闭。仅图片（input asset 全是图）。
 */
export function AssetLightbox({ open, onOpenChange, url, alt = "参考图预览" }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/85 backdrop-blur-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=open]:fade-in-0 data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex items-center justify-center p-6 outline-none"
          onClick={(e) => {
            // 点遮罩（content 自身）= 关闭；点图不冒泡到这里。
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <Dialog.Title className="sr-only">参考图预览</Dialog.Title>
          {url && (
            <img
              src={url}
              alt={alt}
              className="max-h-[92vh] max-w-[92vw] rounded-md object-contain shadow-elev-3"
              onClick={(e) => e.stopPropagation()}
            />
          )}
          <Dialog.Close asChild>
            <ForgeDialogCloseButton
              aria-label="关闭预览"
              className="fixed right-5 top-5 z-10"
            />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
