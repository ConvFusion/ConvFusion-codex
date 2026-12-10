
import logoUrl from '../../assets/favicon.svg'

export function ConvFusionMark({ size = 38 }: { size?: number }): JSX.Element {
  return (
    <img
      src={logoUrl}
      width={size}
      height={size}
      alt="ConvFusion"
      style={{ display: 'block', width: size, height: size }}
    />
  )
}
