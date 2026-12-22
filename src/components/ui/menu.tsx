import type { ReactElement, ReactNode } from 'react'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'

/** Botão que abre uma lista de ações. `trigger` é o próprio botão. */
export function ActionMenu({
  trigger,
  items,
}: {
  trigger: ReactElement
  items: { label: string; icon?: ReactNode; onClick: () => void }[]
}) {
  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger render={trigger} />
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner align="end" sideOffset={4} className="z-50">
          <MenuPrimitive.Popup className="min-w-52 rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-lg outline-none">
            {items.map((item) => (
              <MenuPrimitive.Item
                key={item.label}
                className="flex h-11 cursor-pointer items-center gap-2.5 rounded-md px-3 outline-none data-highlighted:bg-muted [&_svg]:size-4 [&_svg]:text-muted-foreground"
                onClick={item.onClick}
              >
                {item.icon}
                {item.label}
              </MenuPrimitive.Item>
            ))}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  )
}
