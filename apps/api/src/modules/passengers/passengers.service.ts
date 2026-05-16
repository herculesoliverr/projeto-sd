import { Injectable, NotFoundException } from '@nestjs/common';
import { type CreatePassengerDto } from '@ridefleet/shared';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class PassengersService {
  constructor(private readonly prisma: PrismaService) {}

  create(data: CreatePassengerDto) {
    return this.prisma.passenger.create({ data });
  }

  findAll() {
    return this.prisma.passenger.findMany({
      orderBy: { createdAt: 'desc' },
    });
  }

  async findById(id: string) {
    const passenger = await this.prisma.passenger.findUnique({ where: { id } });
    if (!passenger) {
      throw new NotFoundException(`Passenger ${id} not found`);
    }

    return passenger;
  }
}
