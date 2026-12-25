import logo from '@/assets/logo.svg'

interface LogoProps {
  size?: number
}

export function Logo({ size = 32 }: LogoProps) {
  return <img src={logo} width={size} height={size} alt="" />
}
